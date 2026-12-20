// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, statSync, statfsSync, writeFileSync, appendFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { architectures, digest, upstream } from "./base.mjs"
import { checkLoaded, describeArchive, environmentProbe } from "./native-proof.mjs"

/** Run a Docker command, returning its text and accepting subprocess overrides for bounded probes. */
function docker(args, options = {}) {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options })
}

/** Return Docker's local image metadata for the supplied immutable reference or test tag. */
function inspectImage(reference) {
  return JSON.parse(docker(["image", "inspect", reference]))[0]
}

/** Return the default service's uid, gid and ordered numeric group set from the image. */
function identity(image) {
  const [uid, gid, groups] = docker(["run", "--rm", "--network", "none", "--entrypoint", "sh", image, "-ec", "id -u; id -g; id -G"]).trim().split("\n")
  assert.match(uid, /^\d+$/)
  assert.match(gid, /^\d+$/)
  assert.match(groups, /^\d+( \d+)*$/)
  return { uid, gid, groups: groups.split(" ").sort() }
}

/** Check that Docker has kept the loaded image's inherited runtime settings and service identity. */
function checkRuntime(base, loaded, expected) {
  for (const key of ["User", "WorkingDir", "Entrypoint", "Cmd"]) {
    assert.deepEqual(loaded.Config[key] ?? null, base.Config[key] ?? null, key)
  }
  assert.deepEqual(identity(loaded.Id), expected, "The service user or supplementary groups changed")
}

const mountProbe = [
  environmentProbe,
  "import errno, os",
  "from pathlib import Path",
  "account = Path(os.environ['ICLOUD_REMINDERS_ACCOUNTS_FILE'])",
  "session = Path('/var/lib/pyicloud')",
  "owner = (int(sys.argv[2]), int(sys.argv[3]))",
  "assert (os.geteuid(), os.getegid()) == owner",
  "for path in account, session:",
  "    st = path.stat()",
  "    assert (st.st_uid, st.st_gid) == owner",
  "assert adapter['account_binding']('test') == ('test@example.invalid', str(session))",
  "try:",
  "    account.open('r+').close()",
  "except OSError as exc:",
  "    if exc.errno not in (errno.EROFS, errno.EACCES):",
  "        raise",
  "else:",
  "    raise SystemExit('Synthetic account map accepts writes')",
  "(session / 'marker').write_text('session survived')",
  "electron = Path('/opt/magic_mirror/node_modules/electron/dist/electron')",
  "assert os.access(electron, os.X_OK)",
  "with electron.open('rb') as executable:",
  "    header = executable.read(20)",
  "assert header[:6] == b'\\x7fELF\\x02\\x01'",
  "assert int.from_bytes(header[18:20], 'little') == int(sys.argv[4])",
  "from importlib.metadata import PackageNotFoundError, distribution",
  "try:",
  "    notice = distribution('pyicloud').read_text('licenses/LICENSE')",
  "except (OSError, UnicodeError):",
  "    notice = None",
  "try:",
  "    certifi = version('certifi')",
  "except PackageNotFoundError:",
  "    certifi = ''",
  "print(('notice-present' if notice and notice.strip() else 'notice-missing') + ' ' + certifi)",
  "print(Path('/opt/magic_mirror/package.json').read_text())",
].join("\n")

const httpProbe = "from http.client import HTTPConnection\nc = HTTPConnection('127.0.0.1', 8080, timeout=2)\nc.request('GET', '/')\nraise SystemExit(c.getresponse().status != 200)"

/** Verify the sample server inside the same container by the deadline and again after thirty seconds. */
async function checkServer(compose, imageId, deadline) {
  const id = compose(["ps", "-aq", "magicmirror"]).trim()
  assert.match(id, /^[a-f0-9]{64}$/)

  /** Return whether the internal sample server gives HTTP 200 within one bounded attempt. */
  function httpOk(timeout) {
    try {
      docker(["exec", id, "python3", "-EB", "-c", httpProbe], { timeout, stdio: "ignore" })
      return true
    } catch {
      return false
    }
  }

  /** Require our original container, tested image and zero restarts. */
  function stillRunning() {
    const [container] = JSON.parse(docker(["container", "inspect", id]))
    assert.equal(compose(["ps", "-aq", "magicmirror"]).trim(), id)
    assert.equal(container.Image, imageId)
    assert.equal(container.State.Running, true)
    assert.equal(container.RestartCount, 0)
  }

  let responded = false
  while (performance.now() < deadline) {
    if (httpOk(Math.min(5_000, Math.max(1, Math.floor(deadline - performance.now()))))) {
      assert.ok(performance.now() < deadline, "Sample server exceeded its 90-second startup limit")
      responded = true
      break
    }
    await wait(Math.min(1000, Math.max(0, deadline - performance.now())))
  }
  assert.ok(responded, "Sample server did not return HTTP 200 within 90 seconds")
  stillRunning()
  docker(["exec", id, "python3", "-EB", "-c", "from pathlib import Path; assert Path('/var/lib/pyicloud/marker').read_text() == 'session survived'"])
  await wait(30_000)
  assert.ok(httpOk(5_000), "Sample server did not return HTTP 200 after remaining up for 30 seconds")
  stillRunning()
}

/** Verify synthetic mounts, CLI, adapter, Electron and sample startup without using private data. */
async function probe(image, imageId, pin, arch, service, scratch) {
  const account = join(scratch, "accounts.json")
  const session = join(scratch, "session")
  const file = join(scratch, "compose.yaml")
  const adapter = resolve("icloud_reminders.py")
  writeFileSync(account, JSON.stringify({ test: { appleId: "test@example.invalid", cookieDirectory: "/var/lib/pyicloud" } }), { mode: 0o600 })
  mkdirSync(session, { mode: 0o700 })
  execFileSync("sudo", ["chown", service.uid + ":" + service.gid, account, session])
  writeFileSync(file, JSON.stringify({
    services: {
      magicmirror: {
        image,
        pull_policy: "never",
        network_mode: "none",
        environment: { MM_SCENARIO: "server", ICLOUD_REMINDERS_ACCOUNTS_FILE: "/run/reminders/accounts.json" },
        volumes: [
          adapter + ":/probe/icloud_reminders.py:ro",
          account + ":/run/reminders/accounts.json:ro",
          session + ":/var/lib/pyicloud",
        ],
      },
    },
  }))

  /** Invoke the disposable Compose project for this platform. */
  function compose(args, options) {
    return docker(["compose", "--project-name", "mm-native-" + arch, "-f", file, ...args], options)
  }

  try {
    const seed = ["run", "-T", "--rm", "--no-deps", "--entrypoint", "python3", "magicmirror", "-EB", "-c", mountProbe, pin]
    const raw = compose([...seed, service.uid, service.gid, arch === "arm64" ? "183" : "62"]).trim()
    const [versions, sourceInfo, ...packageJson] = raw.split("\n")
    const [notice, certifi] = sourceInfo.split(" ")
    const [python, pyicloud] = versions.split(" ")
    const magicmirror = JSON.parse(packageJson.join("\n")).version
    assert.match(magicmirror, /^\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.-]+)?$/)
    assert.equal(pyicloud, pin)
    const deadline = performance.now() + 90_000
    compose(["up", "-d", "--no-build", "--pull", "never", "magicmirror"], { timeout: 90_000 })
    await checkServer(compose, imageId, deadline)
    return { magicmirror, pyicloud, python, certifi, pyicloudNotice: notice === "notice-present" }
  } finally {
    compose(["down", "--timeout", "5"], { timeout: 25_000 })
  }
}

/** Run and record one native build and verification job for the selected image. */
async function verify() {
  const arch = process.env.MM_ARCH
  const plan = JSON.parse(process.env.MM_SELECTION)
  assert.ok(architectures.includes(arch), "Invalid platform")
  assert.equal(process.arch, arch === "amd64" ? "x64" : arch, "Native runner architecture mismatch")
  assert.equal(plan.commit, process.env.GITHUB_SHA)
  assert.equal(plan.baseReference, upstream + "@" + plan.inputs.baseDigest)
  assert.match(plan.children[arch].digest, /^sha256:[0-9a-f]{64}$/)
  assert.equal(digest(readFileSync("docker/Dockerfile")), plan.inputs.dockerfileHash)
  assert.equal(digest(readFileSync("docker/requirements.lock")), plan.inputs.lockHash)
  const output = process.env.MM_ARTIFACT_DIR
  mkdirSync(output, { recursive: true })
  const spaceBefore = statfsSync(output)
  const archive = join(output, "image.tar")
  const image = "mm-native:" + arch
  const scratch = mkdtempSync(join(tmpdir(), "mm-native-"))
  const context = join(scratch, "context")
  mkdirSync(context)
  for (const name of ["Dockerfile", "requirements.lock"]) {
    cpSync(join("docker", name), join(context, name))
  }

  console.log("Checking the inspected " + arch + " upstream child")
  const baseRef = upstream + "@" + plan.children[arch].digest
  docker(["pull", "--platform", "linux/" + arch, baseRef])
  const base = inspectImage(baseRef)
  assert.equal(base.Os, "linux")
  assert.equal(base.Architecture, arch)
  assert.ok(base.Config.User, "The native base did not declare its service user")
  const service = identity(baseRef)
  console.log("Building the " + arch + " image")
  docker([
    "buildx",
    "build",
    "--platform",
    "linux/" + arch,
    "--provenance=false",
    "--sbom=false",
    "--build-arg",
    "MM_BASE=" + plan.baseReference,
    "--build-arg",
    "MM_RUNTIME_USER=" + base.Config.User,
    "--output",
    "type=docker,oci-mediatypes=true,name=" + image + ",dest=" + archive,
    context,
  ], { stdio: "inherit" })
  console.log("Checking the tested " + arch + " manifest and loaded image")
  const exported = describeArchive(archive, arch)
  docker(["image", "load", "--input", archive])
  const loaded = inspectImage(image)
  checkLoaded(loaded, exported)
  checkRuntime(base, loaded, service)
  console.log("Checking the " + arch + " environment, mounts and sample startup")
  const versions = await probe(image, loaded.Id, plan.pin, arch, service, scratch)
  if (!versions.pyicloudNotice) console.warn("::warning::PyiCloud wheel licence notice is missing or unreadable")
  const after = statfsSync(output)
  const measurements = {
    archiveBytes: statSync(archive).size,
    maxLayerBytes: exported.maxLayerBytes,
    freeBytesBefore: spaceBefore.bavail * spaceBefore.bsize,
    freeBytesAfter: after.bavail * after.bsize,
  }
  const report = {
    arch, commit: plan.commit, selection: plan.selection, inputs: plan.inputs,
    baseChild: plan.children[arch].digest, runId: Number(process.env.GITHUB_RUN_ID),
    baseRevision: base.Config.Labels?.["org.opencontainers.image.revision"] ?? null,
    runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    versions, manifest: exported.descriptor, measurements,
    checks: ["archive", "runtime", "environment", "adapter", "mounts", "electron", "startup"],
  }
  writeFileSync(join(output, "report.json"), JSON.stringify(report) + "\n")
  console.log(JSON.stringify(report))
  appendFileSync(process.env.GITHUB_OUTPUT, "version_" + arch + "=" + versions.magicmirror + "\n")
}

await verify()
