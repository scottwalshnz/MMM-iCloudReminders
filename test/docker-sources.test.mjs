// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { sourceDescription } from "../.github/scripts/sources.mjs"

const metadata = {
  commit: "a".repeat(40),
  versions: { magicmirror: "2.37.0", pyicloud: "2026.11.2" },
  pyicloudNotice: true,
  baseRevision: "b".repeat(40),
}

/** Fail a test that attempts to copy a source already available upstream. */
function unexpectedCopy() {
  assert.fail("A normal source link should not need a copy")
}

const warnings = []
/** Record advisory messages for the source test assertions. */
function warn(message) {
  warnings.push(message)
}

const description = await sourceDescription(metadata, { archive: unexpectedCopy, warn })
assert.ok(description.includes(metadata.baseRevision + "/build"))
assert.match(description, /2026\.11\.2\/#files/)
assert.ok(description.includes(metadata.commit))
assert.ok(description.length <= 512)
assert.deepEqual(warnings, [])
const matching = await sourceDescription({ ...metadata, baseRevision: null }, { warn })
assert.match(matching, /v2\.37\.0\/build/)
assert.match(warnings.pop(), /Upstream build revision unavailable/)

const missing = await sourceDescription({ ...metadata, versions: {}, pyicloudNotice: false }, { warn })
assert.ok(missing.includes(metadata.commit))
assert.ok(warnings.some(
  /** Match the missing wheel notice while keeping the remaining source link usable. */
  message => message.includes("notice"),
))

let attempts = 0
/** Simulate a failed copy for a required source identified as at risk. */
async function failedArchive() {
  attempts += 1
  throw new Error("Simulated copy failure")
}
const fallback = await sourceDescription({ ...metadata, requiredCopies: [{ url: "https://example.invalid/source" }] }, {
  archive: failedArchive,
  warn,
})
assert.equal(attempts, 1)
assert.equal(fallback, description)
assert.ok(warnings.includes("Source link unavailable for Archived source"))
