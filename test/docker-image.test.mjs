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
const fixed = "1de4dec6fd5e1f05bfcf77a60d78907510d7c0def51889c15f4966df627efb8e"
const pin = "pyicloud[cli]==2026.11.2"
const report = { version: "2.37.0", client: "2026.11.2", attempt: "2", certifi: "2026.10.1", recipe: "" }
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
  "git diff "*) echo "$CHANGED" ;;
  "git ls-remote "*) [[ ! -f public.json || -z "$LATE_TIP" ]] || TIP=$LATE_TIP
    printf '%s\\trefs/heads/main\\n' "$TIP" ;;
  "docker buildx imagetools inspect --raw "*) printf '%s' "$UPSTREAM" ;;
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
    for (const name of ["docker", "oras", "git", "curl"]) writeFileSync(join(dir, name), stub, { mode: 0o700 })
    for (const arch of ["amd64", "arm64"]) {
      const folder = join(dir, "image-" + arch + "-2")
      mkdirSync(folder)
      writeFileSync(join(folder, "image.tar"), arch)
    }
    writeFileSync(join(dir, "requirements.txt"), overrides.PIN ?? pin)
    for (const name of ["calls", "outputs"]) writeFileSync(join(dir, name), "")
    const env = {
      PATH: dir + ":" + process.env.PATH, RUNNER_TEMP: dir, GITHUB_OUTPUT: join(dir, "outputs"),
      GITHUB_STEP_SUMMARY: join(dir, "outputs"), GITHUB_ACTOR: "test", GITHUB_TOKEN: "fixture",
      GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "scottwalshnz/MMM-iCloudReminders",
      GITHUB_RUN_ID: "17", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: "abcdef", TIP: "abcdef", LATE_TIP: "",
      GITHUB_EVENT_NAME: "workflow_dispatch", SELECTION: "target", BEFORE: "123", CHANGED: "",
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

assert.ok(run("select", { GITHUB_EVENT_NAME: "schedule" }).outputs.includes(hash(base)))
for (const event of ["pull_request", "push"]) {
  assert.match(run("select", { GITHUB_EVENT_NAME: event }).outputs, /release=false/)
}
assert.match(run("select", { GITHUB_EVENT_NAME: "push", CHANGED: "docker/Dockerfile" }).outputs, /release=true/)
const devl = { GITHUB_REF: "refs/heads/devl" }
assert.match(run("select").outputs, /release=true/)
assert.match(run("select", devl).outputs, /release=false/)
for (const invalid of [
  { ...devl, GITHUB_EVENT_NAME: "push", CHANGED: "docker/Dockerfile" },
  { ...devl, GITHUB_EVENT_NAME: "schedule" },
  { ...devl, GITHUB_REPOSITORY: "fork/MMM-iCloudReminders" },
  { GITHUB_REF: "refs/tags/devl" },
  { GITHUB_REF: "refs/heads/other" },
]) assert.equal(run("select", invalid, false).calls, "")
run("select", { PIN: pin + "0" }, false)
run("select", { UPSTREAM: "{\"manifests\":[]}" }, false)
// The real transition digest must reject the synthetic index, even with a matching client.
for (const ref of [devl, { GITHUB_REF: "refs/heads/main" }]) {
  assert.ok(run("select", { ...ref, SELECTION: "transition" }, false).calls.includes("@sha256:" + fixed))
}
assert.equal(run("select", { SELECTION: "transition", PIN: pin + "0" }, false).calls, "")

const target = run("publish")
assert.match(target.outputs, /wolfi-electron-v2\.37\.0-pyicloud-2026\.11\.2-target-17-2/)
const published = "ghcr.io/scottwalshnz/mm-with-pyicloud@sha256:" + hash(index)
for (const arch of ["amd64", "arm64"]) assert.ok(target.calls.includes("pull --platform linux/" + arch + " " + published))
assert.ok(target.calls.includes("image rm " + published))
assert.ok(target.calls.includes("oras tag " + published + " wolfi-electron"))
assert.match(target.calls, /pull --platform linux\/arm64 .*\n.*image rm .*\n.*pull --platform linux\/amd64 .*[\s\S]*oras tag .* wolfi-electron/)
assert.doesNotMatch(run("publish", { FAIL_REMOVE: "yes" }, false).calls, /pull --platform linux\/amd64|oras tag/)
assert.doesNotMatch(run("publish", { SELECTION: "transition", BASE: "karsten13/magicmirror@sha256:" + fixed }).calls, /oras tag/)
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
