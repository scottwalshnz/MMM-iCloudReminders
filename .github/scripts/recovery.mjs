// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { reservedIndex } from "./publication.mjs"

/** Read the permanent reference and the ordered alias writes for the checked reservation. */
export function observePublication(pending, readTag) {
  reservedIndex(pending)
  const version = "wolfi-electron-v" + pending.versions.magicmirror
  const names = pending.intended.map(
    /** Read the tag name without changing the order of the saved alias intentions. */
    alias => alias.tag,
  )
  if (pending.selection === "target") assert.deepEqual(names, [version, "wolfi-electron"])
  else {
    assert.equal(pending.selection, "transition")
    assert.ok(names.length === 0 || (names.length === 1 && names[0] === version), "Invalid transition alias")
  }
  const permanent = readTag(pending.tag)
  assert.ok(permanent === null || permanent === pending.indexDigest, "Unexpected permanent tag digest")
  const moved = []
  const remaining = []
  for (const alias of pending.intended) {
    if (alias.previous !== null) assert.match(alias.previous, /^sha256:[0-9a-f]{64}$/)
    const actual = readTag(alias.tag)
    if (actual === pending.indexDigest) {
      assert.ok(permanent && remaining.length === 0, "Alias writes are out of order")
      moved.push({ tag: alias.tag, digest: actual })
    } else {
      assert.equal(actual, alias.previous, "Conflicting alias " + alias.tag)
      remaining.push(alias)
    }
  }
  return { published: permanent !== null, moved, remaining }
}

/** Decide recovery from the observed references and confirmed freshness without hiding a failed freshness check. */
export function recoverAction(observed, fresh) {
  if (observed.moved.length > 0 && observed.remaining.length === 0) return "success"
  assert.ok(typeof fresh === "boolean", "Release freshness is unresolved")
  if (!fresh) return observed.moved.length ? "version-only" : "abandoned"
  return observed.published ? "verify" : "restore"
}

/** Record exactly one final outcome for the current reservation and preserve the other history entries. */
export function completeHistory(state, pending, outcome, observed) {
  assert.deepEqual(state.pending, pending, "The reservation changed before completion")
  assert.ok(["success", "version-only", "abandoned"].includes(outcome))
  const { indexBase64, intended, ...details } = pending
  assert.ok(indexBase64 && Array.isArray(intended))
  return { ...state, pending: null, releases: [...state.releases, { ...details, aliases: observed.moved, outcome }] }
}

/** Require both anonymous workers to report the reserved index and their exact tested native child. */
export function matchAnonymous(pending, arm64, amd64) {
  for (const [arch, report] of [["arm64", arm64], ["amd64", amd64]]) {
    assert.ok(report, "Missing anonymous result for " + arch)
    assert.equal(report.arch, arch)
    assert.equal(report.index, pending.indexDigest)
    assert.equal(report.child, pending.reports[arch].manifest.digest)
  }
}
