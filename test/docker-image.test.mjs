// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { digest, readPin, resolveBase, transitionPin, upstream } from "../.github/scripts/base.mjs"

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
