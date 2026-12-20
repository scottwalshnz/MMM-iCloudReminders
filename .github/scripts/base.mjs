// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"

export const upstream = "karsten13/magicmirror"
export const rollingTag = "wolfi-electron"
export const transitionDigest = "sha256:1de4dec6fd5e1f05bfcf77a60d78907510d7c0def51889c15f4966df627efb8e"
export const transitionPin = "2026.11.2"
export const architectures = ["arm64", "amd64"]
const imageTypes = ["application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"]

/** Return the prefixed SHA-256 digest of the exact supplied bytes. */
export function digest(bytes) {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex")
}

/** Read the single versioned PyiCloud CLI requirement from the module requirements text. */
export function readPin(requirements) {
  const match = /^pyicloud\[cli\]==([0-9][0-9a-zA-Z.!+_-]*)$/.exec(requirements.trim())
  assert.ok(match, "requirements.txt must contain one exact PyiCloud CLI pin")
  return match[1]
}

/** Return registry index bytes for the supplied image reference without normalising them. */
function fetchIndex(reference) {
  return execFileSync("docker", ["buildx", "imagetools", "inspect", "--raw", reference])
}

/** Read one index for the requested selection and return its immutable reference and native children. */
export function resolveBase({ selection, pin, transitionRetired = false }, inspect = fetchIndex) {
  assert.ok(selection === "target" || selection === "transition", "Unsupported image selection")
  if (selection === "transition") {
    assert.ok(!transitionRetired, "Transition builds are retired")
    assert.equal(pin, transitionPin, "Transition requires the FR-000 PyiCloud pin")
  }
  const reference = selection === "transition" ? upstream + "@" + transitionDigest : upstream + ":" + rollingTag
  const bytes = inspect(reference)
  const baseDigest = digest(bytes)
  if (selection === "transition") {
    assert.equal(baseDigest, transitionDigest, "Upstream bytes do not match FR-000")
  }

  const index = JSON.parse(bytes)
  assert.ok(index.schemaVersion === 2 && Array.isArray(index.manifests), "Expected a multi-platform image index")
  const children = {}
  for (const descriptor of index.manifests) {
    const platform = descriptor.platform
    if (platform?.os !== "linux" || !architectures.includes(platform.architecture)) continue
    const architecture = platform.architecture
    assert.ok(!children[architecture], "Duplicate Linux " + architecture + " child")
    assert.ok(imageTypes.includes(descriptor.mediaType), "Expected a native image manifest for " + architecture)
    assert.match(descriptor.digest, /^sha256:[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(descriptor.size) && descriptor.size > 0, "Invalid child manifest size")
    children[architecture] = descriptor
  }
  for (const architecture of architectures) {
    assert.ok(children[architecture], "Missing Linux " + architecture + " child")
  }
  assert.notEqual(children.arm64.digest, children.amd64.digest, "Native children must be distinct")
  return { baseDigest, baseReference: upstream + "@" + baseDigest, children }
}
