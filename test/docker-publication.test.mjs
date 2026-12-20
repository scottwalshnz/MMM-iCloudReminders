// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { digest } from "../.github/scripts/base.mjs"
import { allocate, imageChecks, manifestMediaType, publishReserved, reserve, reservedIndex } from "../.github/scripts/publication.mjs"

const plan = {
  selection: "transition", commit: "a".repeat(40), pin: "2026.11.2",
  children: { arm64: { digest: digest("arm-base") }, amd64: { digest: digest("amd-base") } },
  inputs: { baseDigest: digest("base"), dockerfileHash: digest("file"), lockHash: digest("lock") },
}
const run = { runId: 1, runAttempt: 1, comparedVersion: "2.37.0" }
const state = { releases: [], pending: null }
const description = "Versioned upstream links"

/** Return one synthetic native report matching the selected release and its compared version. */
function report(arch) {
  return {
    arch, commit: plan.commit, selection: plan.selection, inputs: plan.inputs,
    baseChild: plan.children[arch].digest, runId: 1, runAttempt: 1,
    versions: { magicmirror: "2.37.0", pyicloud: plan.pin, python: "3.13.15" },
    checks: imageChecks,
    manifest: { platform: { os: "linux", architecture: arch }, digest: digest(arch), mediaType: manifestMediaType, size: 500 },
  }
}

/** Return null for an unused tag in an empty synthetic registry. */
function missing() {
  return null
}

/** Return a foreign index digest for an occupied tag. */
function occupied() {
  return digest("foreign")
}

const reports = { amd64: report("amd64"), arm64: report("arm64") }
const request = { state, plan, reports, run, description }
const pending = reserve(request, missing)
const first = "wolfi-electron-v2.37.0-pyicloud-2026.11.2-r1"
assert.equal(pending.tag, first)
const disk = JSON.parse(JSON.stringify(pending))
const index = JSON.parse(reservedIndex(disk))
assert.deepEqual(index.manifests, [reports.arm64.manifest, reports.amd64.manifest])
assert.equal(index.annotations["org.opencontainers.image.version"], first)
assert.equal(index.annotations["org.opencontainers.image.description"], description)
assert.throws(reservedIndex.bind(null, { ...disk, indexBase64: "AAAA" }), /bytes changed/)

const abandoned = { ...pending, selection: "target", outcome: "abandoned", aliases: [] }
assert.match(allocate({ releases: [abandoned], pending: null }, plan.selection, pending.versions).tag, /-r2$/)
const targetVersion = { ...abandoned, outcome: "version-only", versions: { ...pending.versions, pyicloud: "2026.10.1" } }
assert.deepEqual(allocate({ releases: [targetVersion], pending: null }, plan.selection, pending.versions).aliases, [])
assert.throws(reserve.bind(null, request, occupied), /Permanent tag/)
assert.throws(reserve.bind(null, { ...request, state: { releases: [], pending } }, missing), /pending release/)
assert.throws(reserve.bind(null, { ...request, run: { ...run, runAttempt: 2 } }, missing), /run attempt/)
assert.throws(reserve.bind(null, { ...request, plan: { ...plan, commit: "b".repeat(40) } }, missing), /Expected/)

const writes = []
/** Record a child write instead of publishing the test fixture. */
function mockChild(image) {
  writes.push(image.proof.descriptor.platform.architecture)
}

/** Check the published fixture bytes and record the permanent tag write. */
function mockIndex(tag, bytes, previous) {
  assert.equal(previous, null)
  assert.equal(tag, first)
  writes.push(tag)
  return digest(bytes)
}
const mockRegistry = { pushChild: mockChild, writeIndex: mockIndex }
const images = { arm64: { proof: { descriptor: reports.arm64.manifest } }, amd64: { proof: { descriptor: reports.amd64.manifest } } }
assert.throws(publishReserved.bind(null, { state }, pending, images, mockRegistry), /not recorded/)
assert.deepEqual(writes, [])
publishReserved({ state: { ...state, pending: disk } }, pending, images, mockRegistry)
assert.deepEqual(writes, ["arm64", "amd64", first])
