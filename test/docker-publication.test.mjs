// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { missingSetupRepository } from "../.github/scripts/registry.mjs"
import { digest } from "../.github/scripts/base.mjs"
import { allocate, imageChecks, manifestMediaType, publishReserved, reserve, reservedIndex } from "../.github/scripts/publication.mjs"
import { completeHistory, matchAnonymous, observePublication, recoverAction } from "../.github/scripts/recovery.mjs"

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

const aliases = [{ tag: "wolfi-electron-v2.37.0", previous: null }, { tag: "wolfi-electron", previous: null }]
const targetPending = { ...pending, selection: "target", intended: aliases }

/** Return a complete tag lookup for the supplied permanent and alias digests. */
function lookup(published, version = null, rolling = null) {
  const refs = new Map([[first, published], [aliases[0].tag, version], [aliases[1].tag, rolling]])
  return refs.get.bind(refs)
}

const indexDigest = pending.indexDigest
const before = observePublication(targetPending, lookup(null))
assert.equal(recoverAction(before, true), "restore")
assert.equal(recoverAction(before, false), "abandoned")
assert.throws(recoverAction.bind(null, before, undefined), /freshness/)
const published = observePublication(targetPending, lookup(indexDigest))
assert.equal(recoverAction(published, true), "verify")
assert.equal(recoverAction(published, false), "abandoned")
const partial = observePublication(targetPending, lookup(indexDigest, indexDigest))
assert.equal(recoverAction(partial, true), "verify")
assert.equal(recoverAction(partial, false), "version-only")
const promoted = observePublication(targetPending, lookup(indexDigest, indexDigest, indexDigest))
assert.equal(recoverAction(promoted, undefined), "success")
const zeroAliases = { ...pending, intended: [] }
assert.equal(recoverAction(observePublication(zeroAliases, lookup(indexDigest)), true), "verify")
assert.throws(observePublication.bind(null, targetPending, lookup(indexDigest, null, indexDigest)), /out of order/)
assert.throws(observePublication.bind(null, targetPending, lookup(null, indexDigest)), /out of order/)
assert.throws(observePublication.bind(null, targetPending, lookup(indexDigest, digest("foreign"))), /Conflicting alias/)
assert.throws(observePublication.bind(null, targetPending, lookup(digest("foreign"))), /permanent tag/)
const settled = completeHistory({ ...state, pending: targetPending }, targetPending, "version-only", partial)
assert.equal(settled.pending, null)
assert.equal(settled.releases.length, 1)
assert.deepEqual(settled.releases[0].aliases, partial.moved)
assert.throws(completeHistory.bind(null, settled, targetPending, "success", promoted), /changed before completion/)
assert.throws(matchAnonymous.bind(null, zeroAliases, null, null), /Missing anonymous result for arm64/)
const arm = { arch: "arm64", index: indexDigest, child: reports.arm64.manifest.digest }
const amd = { arch: "amd64", index: indexDigest, child: reports.amd64.manifest.digest }
assert.throws(matchAnonymous.bind(null, zeroAliases, arm, null), /Missing anonymous result for amd64/)
assert.throws(matchAnonymous.bind(null, zeroAliases, arm, { ...amd, index: digest("other") }), /Expected/)
matchAnonymous(zeroAliases, arm, amd)

assert.ok(missingSetupRepository("Error response from registry: name unknown: repository name not known to registry\n"))
assert.equal(missingSetupRepository("Error response from registry: unauthorized"), false)
assert.equal(missingSetupRepository("404 Not Found"), false)
