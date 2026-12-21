// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

/** Return the SHA-256 hex digest of a fixture's exact bytes. */
function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

const base = "{\"manifests\":[{\"platform\":{\"os\":\"linux\",\"architecture\":\"arm64\"}},{\"platform\":{\"os\":\"linux\",\"architecture\":\"amd64\"}}]}\n"
const client = "2099.1.7"
const pin = "pyicloud[cli]==" + client
const report = { version: "2.40.0", client, attempt: "2", certifi: "2026.10.1", recipe: "" }
const arm = { ...report, child: "sha256:" + hash("child1"), hash: hash("arm64") }
const amd = { ...report, child: "sha256:" + hash("child2"), hash: hash("amd64") }
const index = JSON.stringify({ manifests: [
  { platform: { os: "linux", architecture: "arm64" }, digest: arm.child },
  { platform: { os: "linux", architecture: "amd64" }, digest: amd.child },
] })

// Stub every outbound command. Fail closed on any unrecognised call.
const stub = `#!/usr/bin/env bash
set -eu
echo "$0 $*" >> calls
case "$(basename "$0") $*" in
  "git diff "*) if [[ -n "$CHANGED" && " $* " == *" $CHANGED "* ]]; then echo "$CHANGED"; fi ;;
  "git ls-remote "*) [[ ! -f public.json || -z "$LATE_TIP" ]] || TIP=$LATE_TIP
    printf '%s\\trefs/heads/main\\n' "$TIP" ;;
  "docker buildx imagetools inspect --raw "*) printf '%s' "$UPSTREAM" ;;
  "uv pip compile --universal --python-version 3.11 --generate-hashes requirements.txt")
    printf 'pyicloud==%s --hash=sha256:%s\\n' "$(cut -d= -f3 requirements.txt)" "$WHEEL_HASH" ;;
  "dpkg --print-architecture") echo "$ARCH" ;;
  "docker pull --platform "*) ;;
  "docker image inspect "*) echo '[{"Config":{"User":"node"}}]' ;;
  "docker buildx build "*)
    [[ $(sha256sum "\${!#}/requirements.lock" | cut -d' ' -f1) == "$LOCK_SHA" ]] || exit 99
    echo verified-context >> calls
    exit 86 ;;
  "docker login "*) cat >/dev/null ;;
  "docker buildx imagetools create "*) ;;
  "docker --config "*)
    [[ $(cat "$2/config.json") == '{"auths":{"ghcr.io":{}}}' ]] || exit 1
    case "$3" in
      pull)
        [[ $5 != "$FAIL_PULL" && ! -e local-ref ]] || exit 1
        printf '%s' "$6" >local-ref ;;
      image)
        [[ $4 == rm && $5 == "$(cat local-ref)" && -z "$FAIL_REMOVE" ]] || exit 1
        rm local-ref ;;
      *) exit 99 ;;
    esac ;;
  "oras cp --from-oci-layout "*) ;;
  "oras manifest fetch "*) [[ -n "$DOCKER_CONFIG" ]]; printf '%s' "$INDEX" >public.json ;;
  "oras tag "*) [[ $TAG_ERROR == no ]] ;;
  "oras resolve "*) echo "$ROLLING" ;;
  "curl "*) [[ -n "$COPY_MODE" ]] || exit 22; printf 'sample' >source ;;
  "oras repo tags "*) [[ $COPY_MODE != unavailable ]] || exit 1; echo "$KNOWN_TAG" ;;
  "oras push "*) [[ $COPY_MODE == new ]] ;;
  *) exit 99 ;;
esac
`

/** Run one helper in isolation with synthetic inputs, check the expected outcome and return the command log and outputs. */
function run(script, overrides = {}, success = true) {
  const dir = mkdtempSync(join(tmpdir(), "mm-image-"))
  try {
    const bin = join(dir, "bin")
    mkdirSync(bin)
    for (const name of ["docker", "oras", "git", "curl", "uv", "dpkg", "sudo"]) writeFileSync(join(bin, name), stub, { mode: 0o700 })
    mkdirSync(join(dir, "docker"))
    writeFileSync(join(dir, "docker", "Dockerfile"), "FROM scratch\n")
    for (const arch of ["amd64", "arm64"]) {
      const folder = join(dir, "image-" + arch + "-2")
      mkdirSync(folder)
      writeFileSync(join(folder, "image.tar"), arch)
    }
    writeFileSync(join(dir, "requirements.txt"), overrides.PIN ?? pin)
    for (const name of ["calls", "outputs"]) writeFileSync(join(dir, name), "")
    const env = {
      PATH: bin + ":" + process.env.PATH, WHEEL_HASH: hash("wheel"), RUNNER_TEMP: dir, TMPDIR: dir, GITHUB_OUTPUT: join(dir, "outputs"),
      GITHUB_STEP_SUMMARY: join(dir, "outputs"), GITHUB_ACTOR: "test", GITHUB_TOKEN: "fixture",
      GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "scottwalshnz/MMM-iCloudReminders",
      GITHUB_RUN_ID: "17", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: "abcdef", TIP: "abcdef", LATE_TIP: "",
      GITHUB_EVENT_NAME: "workflow_dispatch", BEFORE: "123", CHANGED: "",
      BASE: "karsten13/magicmirror@sha256:" + hash(base), UPSTREAM: base,
      ARM: JSON.stringify(arm), AMD: JSON.stringify(amd), INDEX: index, FAIL_PULL: "", FAIL_REMOVE: "",
      ROLLING: "sha256:" + hash(index), TAG_ERROR: "no", COPY_MODE: "", KNOWN_TAG: "", ...overrides,
    }
    const result = spawnSync("bash", [resolve(".github/scripts/" + script + ".sh")], { cwd: dir, env, encoding: "utf8" })
    assert.ifError(result.error)
    assert.equal(result.signal, null)
    assert.notEqual(result.status, 99, "Unexpected call in fixture")
    assert.equal(result.status === 0, success, result.stderr + result.stdout)
    return { stdout: result.stdout, calls: readFileSync(join(dir, "calls"), "utf8"), outputs: readFileSync(env.GITHUB_OUTPUT, "utf8") }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const weekly = run("select", { GITHUB_EVENT_NAME: "schedule" })
assert.ok(weekly.outputs.includes(hash(base)))
assert.match(weekly.outputs, /release=true/)
assert.equal(weekly.calls.split("inspect --raw karsten13/magicmirror:wolfi-electron").length, 2)
for (const event of ["pull_request", "push"]) {
  assert.match(run("select", { GITHUB_EVENT_NAME: event }).outputs, /release=false/)
}
for (const CHANGED of ["docker/Dockerfile", "requirements.txt"]) {
  assert.match(run("select", { GITHUB_EVENT_NAME: "push", CHANGED }).outputs, /release=true/)
}
assert.match(run("select", { GITHUB_EVENT_NAME: "push", CHANGED: ".github/scripts/native.sh" }).outputs, /release=false/)
const devl = { GITHUB_REF: "refs/heads/devl" }
assert.match(run("select").outputs, /release=true/)
const candidate = run("select", devl)
assert.match(candidate.outputs, /release=false/)
assert.equal(candidate.calls.match(/uv pip compile/g)?.length, 1)
assert.equal(/^client=(.+)$/m.exec(candidate.outputs)[1], client)
assert.ok(candidate.outputs.includes("lock_sha=" + hash("pyicloud==" + client + " --hash=sha256:" + hash("wheel") + "\n")))
const plan = {
  CLIENT: client, ATTEMPT: report.attempt,
  LOCK_B64: /^lock=(.+)$/m.exec(candidate.outputs)[1], LOCK_SHA: /^lock_sha=(.+)$/m.exec(candidate.outputs)[1],
}
// Stop at the Docker build boundary after checking the generated lock in each native context.
for (const ARCH of ["arm64", "amd64"]) {
  const native = run("native", { ...plan, ARCH }, false)
  assert.ok(native.calls.includes("docker buildx build --platform linux/" + ARCH + " "))
  assert.match(native.calls, /verified-context/)
  assert.doesNotMatch(native.calls, /uv pip compile/)
}
assert.doesNotMatch(run("native", { ...plan, ARCH: "arm64", LOCK_SHA: hash("bad") }, false).calls, /docker buildx build/)
for (const PIN of ["pyicloud==" + client, "pyicloud[cli]>=1.0.0", pin + "\nextra", "pyicloud[cli]==1..2"]) {
  assert.equal(run("select", { PIN }, false).calls, "")
}
for (const invalid of [
  { ...devl, GITHUB_EVENT_NAME: "push", CHANGED: "docker/Dockerfile" },
  { ...devl, GITHUB_EVENT_NAME: "schedule" },
  { ...devl, GITHUB_REPOSITORY: "fork/MMM-iCloudReminders" },
  { GITHUB_REF: "refs/tags/devl" },
  { GITHUB_REF: "refs/heads/other" },
]) assert.equal(run("select", invalid, false).calls, "")
run("select", { UPSTREAM: "{\"manifests\":[]}" }, false)
const target = run("publish")
const buildTag = "wolfi-electron-v" + report.version + "-pyicloud-" + client + "-target-17-2"
assert.ok(target.outputs.includes(buildTag))
assert.ok(target.calls.includes("docker buildx imagetools create -t ghcr.io/scottwalshnz/mm-with-pyicloud:" + buildTag + " "))
assert.ok(target.calls.includes("https://pypi.org/project/pyicloud/" + client + "/#files"))
const published = "ghcr.io/scottwalshnz/mm-with-pyicloud@sha256:" + hash(index)
for (const arch of ["amd64", "arm64"]) assert.ok(target.calls.includes("pull --platform linux/" + arch + " " + published))
assert.ok(target.calls.includes("image rm " + published))
assert.ok(target.calls.includes("oras tag " + published + " wolfi-electron"))
assert.match(target.calls, /pull --platform linux\/arm64 .*\n.*image rm .*\n.*pull --platform linux\/amd64 .*[\s\S]*oras tag .* wolfi-electron/)
assert.doesNotMatch(run("publish", { FAIL_REMOVE: "yes" }, false).calls, /pull --platform linux\/amd64|oras tag/)
const moved = run("publish", { LATE_TIP: "other" }, false)
assert.match(moved.calls, /pull --platform linux\/amd64/)
assert.doesNotMatch(moved.calls, /oras tag/)
for (const override of [
  devl,
  { GITHUB_EVENT_NAME: "pull_request" },
  { TIP: "other" },
  { ARM: "" },
  { ARM: JSON.stringify({ ...arm, attempt: "1" }) },
  { AMD: JSON.stringify({ ...amd, hash: arm.hash }) },
  { AMD: JSON.stringify({ ...amd, version: "2.38.0" }) },
  { AMD: JSON.stringify({ ...amd, client: "2099.1.8" }) },
]) {
  assert.doesNotMatch(run("publish", override, false).calls, /oras cp|docker login|oras tag/)
}
for (const override of [{ FAIL_PULL: "linux/amd64" }, { INDEX: index.replace(amd.child, arm.child) }, { UPSTREAM: base + " " }]) {
  assert.doesNotMatch(run("publish", override, false).calls, /oras tag/)
}
assert.match(run("publish", { TAG_ERROR: "yes", ROLLING: arm.child }, false).calls, /oras resolve/)
const copies = { COPIES: JSON.stringify([{ url: "https://example.invalid/source" }]) }
const source = run("publish", copies)
assert.match(source.calls, /curl .*example.invalid/)
assert.match(source.stdout, /::warning::Required source copy unavailable/)
assert.match(source.outputs, /Verified target/)
const uncertain = run("publish", { ...copies, COPY_MODE: "unavailable" })
assert.match(uncertain.calls, /oras repo tags/)
assert.doesNotMatch(uncertain.calls, /oras push/)
assert.match(uncertain.stdout, /::warning::Required source copy unavailable/)
assert.match(uncertain.outputs, /Verified target/)
const tag = "source-" + hash("sample")
const existing = run("publish", { ...copies, COPY_MODE: "existing", KNOWN_TAG: tag })
assert.doesNotMatch(existing.calls, /oras push/)
assert.ok(existing.outputs.includes(tag))
assert.match(run("publish", { ...copies, COPY_MODE: "new" }).calls, /oras push .*:source-/)
