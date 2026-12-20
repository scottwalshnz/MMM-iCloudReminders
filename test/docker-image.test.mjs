// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { digest, readPin, resolveBase, transitionPin, upstream } from "../.github/scripts/base.mjs"
import { choose, resolveInputs, routeFor } from "../.github/scripts/select.mjs"

const mediaType = "application/vnd.oci.image.manifest.v1+json"
const amd64 = { mediaType, digest: digest("AMD64"), size: 601, platform: { os: "linux", architecture: "amd64" } }
const arm64 = { mediaType, digest: digest("ARM64"), size: 620, platform: { os: "linux", architecture: "arm64", variant: "v8" } }
const attestation = { platform: { os: "unknown", architecture: "unknown" } }
const target = { selection: "target", pin: transitionPin }

/** Return fresh index bytes with the supplied manifests in the original order and a trailing newline. */
function index(manifests = [amd64, attestation, arm64]) {
  return Buffer.from(JSON.stringify({ schemaVersion: 2, manifests }, null, 2) + "\n")
}

/** Return a fresh index read with no live registry access. */
function readFixture() {
  return index()
}

/** Fail an operation that unexpectedly tries to resolve an image. */
function unused() {
  assert.fail("Unexpected base lookup")
}

let reads = 0
/** Return the target fixture and count each lookup of its rolling tag. */
function readTarget(ref) {
  assert.equal(ref, upstream + ":wolfi-electron")
  reads += 1
  return readFixture()
}
assert.equal(readPin("pyicloud[cli]==2026.11.2\n"), transitionPin)
assert.throws(readPin.bind(null, "pyicloud==2026.11.2"), /CLI pin/)
const resolved = resolveBase(target, readTarget)
assert.equal(reads, 1)
assert.equal(resolved.baseDigest, digest(readFixture()))
assert.equal(resolved.baseReference, upstream + "@" + digest(readFixture()))
assert.deepEqual(resolved.children, { arm64, amd64 })
assert.throws(resolveBase.bind(null, { selection: "setup" }, unused), /Unsupported/)
assert.throws(resolveBase.bind(null, { selection: "transition", pin: "2027.1.1" }, unused), /FR-000 PyiCloud/)
assert.throws(resolveBase.bind(null, { selection: "transition", pin: transitionPin, transitionRetired: true }, unused), /retired/)
assert.throws(resolveBase.bind(null, { selection: "transition", pin: transitionPin }, readFixture), /match FR-000/)

for (const [manifests, error] of [
  [[amd64], /Missing Linux arm64/],
  [[amd64, arm64, { ...arm64, platform: { os: "linux", architecture: "arm64" } }], /Duplicate/],
  [[amd64, { ...arm64, platform: { os: "linux", architecture: "arm" } }], /Missing Linux arm64/],
  [[amd64, { ...arm64, platform: { os: "windows", architecture: "arm64" } }], /Missing Linux arm64/],
  [[amd64, { ...arm64, digest: amd64.digest }], /must be distinct/],
  [[amd64, { ...arm64, size: 0 }], /Invalid child manifest size/],
]) {
  /** Return index bytes containing the malformed native child for this case. */
  function malformed() {
    return index(manifests)
  }
  assert.throws(resolveBase.bind(null, target, malformed), error)
}

/** Return a new resolved candidate, optionally changing one build input or its source commit. */
function candidate(change = {}, commit = "a".repeat(40)) {
  return {
    commit,
    inputs: {
      baseDigest: resolved.baseDigest,
      dockerfileHash: digest("Dockerfile"),
      lockHash: digest("Lock"),
      ...change,
    },
  }
}

/** Return a valid fresh history with no reservations or releases. */
function emptyHistory() {
  return { releases: [], pending: null }
}

/** Return a new history with later unrelated and incomplete attempts after the target's success. */
function history(pending = null) {
  const first = candidate()
  const later = candidate({ baseDigest: digest("Later") })
  return {
    pending,
    releases: [
      { selection: "target", outcome: "success", inputs: first.inputs },
      { selection: "transition", outcome: "success", inputs: later.inputs },
      { selection: "target", outcome: "abandoned", inputs: later.inputs },
      { selection: "target", outcome: "version-only", inputs: later.inputs },
    ],
  }
}

/** Simulate a truncated history missing its reservation field. */
function truncatedHistory() {
  return { releases: history().releases }
}

/** Supply fixture bytes for the root client pin and both build inputs. */
function readInput(path) {
  if (path === "requirements.txt") return "pyicloud[cli]==2026.11.2\n"
  if (path === "docker/Dockerfile") return Buffer.from("Dockerfile")
  if (path === "docker/requirements.lock") return Buffer.from("Lock")
  assert.fail("Unexpected input file " + path)
}

const pinnedInputs = resolveInputs({ selection: "target", commit: "a".repeat(40) }, readInput, readFixture)
assert.equal(pinnedInputs.pin, transitionPin)
assert.equal(pinnedInputs.baseReference, resolved.baseReference)
assert.deepEqual(pinnedInputs.children, resolved.children)
assert.deepEqual(pinnedInputs.inputs, candidate().inputs)
assert.equal(choose(target, emptyHistory, candidate).action, "build")
assert.equal(choose(target, history, candidate).action, "skip")
assert.equal(choose(target, history, candidate.bind(null, {}, "b".repeat(40))).action, "skip")
assert.equal(choose({ ...target, force: true }, history, candidate).action, "build")
assert.equal(choose({ ...target, validation: true }, unused, candidate).action, "validate")
assert.equal(choose({ ...target, force: true }, history.bind(null, { selection: "target" }), unused).action, "resume")
assert.throws(choose.bind(null, { ...target, force: true }, history.bind(null, { selection: "transition" }), unused), /pending/)
assert.throws(choose.bind(null, { ...target, force: true }, truncatedHistory, unused), /history/)
assert.throws(choose.bind(null, { ...target, force: "false" }, unused, unused), /boolean/)
for (const key of ["baseDigest", "dockerfileHash", "lockHash"]) {
  assert.equal(choose(target, history, candidate.bind(null, { [key]: digest(key) })).action, "build")
}

/** Simulate a main push that contains a release input change. */
function changed() {
  return true
}

/** Simulate a main push that contains workflow changes only. */
function workflowOnly() {
  return false
}

assert.deepEqual(routeFor({ event: "push", automation: false }, unused), { selection: "target", validation: true })
assert.deepEqual(routeFor({ event: "pull_request", automation: true }, unused), { selection: "target", validation: true })
assert.deepEqual(routeFor({ event: "push", automation: true }, workflowOnly), { selection: "target", validation: true })
assert.deepEqual(routeFor({ event: "push", automation: true }, changed), { selection: "target", validation: false })
assert.deepEqual(routeFor({ event: "schedule", automation: true }, unused), { selection: "target", validation: false })
assert.throws(routeFor.bind(null, { event: "workflow_dispatch", automation: false, selection: "target" }, unused), /Unsupported/)
assert.throws(routeFor.bind(null, { event: "workflow_dispatch", automation: true, selection: "setup" }, unused), /retired/)
