// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { compareVersions } from "../.github/scripts/native-proof.mjs"

assert.equal(compareVersions("transition", "2.37.0", "2.37.0"), "2.37.0")
assert.equal(compareVersions("target", "2.38.0", "2.38.0"), "2.38.0")
for (const [selection, arm64, amd64, error] of [
  ["target", "", "2.38.0", /missing.*ARM64/i],
  ["target", "2.38.0", "", /missing.*AMD64/i],
  ["target", "2.37.0", "2.38.0", /ARM64=2\.37\.0 AMD64=2\.38\.0/],
  ["transition", "2.38.0", "2.38.0", /must install MagicMirror 2\.37\.0/],
]) {
  assert.throws(compareVersions.bind(null, selection, arm64, amd64), error)
}
