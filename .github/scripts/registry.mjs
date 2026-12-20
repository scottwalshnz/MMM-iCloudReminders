// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { digest } from "./base.mjs"
import { describeArchive } from "./native-proof.mjs"
import { history, indexMediaType, manifestMediaType, repository, sourceRepository } from "./publication.mjs"

/** Run ORAS with a bounded registry operation and return its stdout without logging credentials. */
function oras(args, options = {}) {
  return execFileSync("oras", args, { encoding: "utf8", timeout: 600_000, ...options })
}

/** Authenticate trusted publication against GHCR using the job token from its environment. */
export function login() {
  const { GITHUB_ACTOR, GITHUB_TOKEN } = process.env
  assert.ok(GITHUB_ACTOR && GITHUB_TOKEN, "Missing trusted GitHub credentials")
  oras(["login", "ghcr.io", "--username", GITHUB_ACTOR, "--password-stdin"], { input: GITHUB_TOKEN })
}

/** Return the list of tags from the authorised registry repository. */
export function tags() {
  return new Set(oras(["repo", "tags", repository]).trim().split(/\s+/).filter(Boolean))
}

/** Read the remote descriptor for a tag or a digest and reject an unreadable response. */
function describe(ref) {
  const descriptor = JSON.parse(oras(["manifest", "fetch", "--descriptor", ref]))
  assert.match(descriptor.digest, /^sha256:[0-9a-f]{64}$/)
  assert.ok(Number.isSafeInteger(descriptor.size) && descriptor.size > 0, "Invalid registry descriptor size")
  return descriptor
}

/** Return a tag digest, treating absence as valid only when a successful listing proves it. */
export function tagDigest(tag, known = tags()) {
  return known.has(tag) ? describe(repository + ":" + tag).digest : null
}

/** Read and hash the tagged history and its sole JSON layer before returning the state. */
export function readHistory() {
  const directory = mkdtempSync(join(tmpdir(), "mm-state-"))
  try {
    const descriptor = describe(repository + ":state")
    const manifestPath = join(directory, "manifest.json")
    const statePath = join(directory, "state.json")
    oras(["manifest", "fetch", "--output", manifestPath, repository + "@" + descriptor.digest])
    const manifestBytes = readFileSync(manifestPath)
    assert.equal(manifestBytes.length, descriptor.size)
    assert.equal(digest(manifestBytes), descriptor.digest)
    const manifest = JSON.parse(manifestBytes)
    assert.equal(manifest.layers.length, 1, "Expected one history layer")
    const [layer] = manifest.layers
    assert.equal(layer.mediaType, "application/json")
    assert.match(layer.digest, /^sha256:[0-9a-f]{64}$/)
    oras(["blob", "fetch", "--output", statePath, repository + "@" + layer.digest])
    const bytes = readFileSync(statePath)
    assert.equal(bytes.length, layer.size)
    assert.equal(digest(bytes), layer.digest)
    return { digest: descriptor.digest, state: history(JSON.parse(bytes)) }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Write one state snapshot and return its checked readback. Initial setup is the only unreserved write. */
export function writeHistory(state, expected) {
  history(state)
  if (expected !== null) {
    assert.equal(describe(repository + ":state").digest, expected, "Release history changed")
  }
  const directory = mkdtempSync(join(tmpdir(), "mm-state-"))
  try {
    writeFileSync(join(directory, "state.json"), JSON.stringify(state))
    oras(["push", "--annotation", "org.opencontainers.image.source=" + sourceRepository, repository + ":state", "state.json:application/json"], { cwd: directory })
    const readback = readHistory()
    assert.deepEqual(readback.state, state, "Release history readback differs")
    return readback
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Stream a possibly large local file and return its content digest. */
async function fileDigest(path) {
  const hash = createHash("sha256")
  for await (const bytes of createReadStream(path)) hash.update(bytes)
  return "sha256:" + hash.digest("hex")
}

/** Verify the exact tested OCI manifest and each blob from one native build artifact. */
export async function verifyArtifact(directory, report) {
  const archive = join(directory, "image.tar")
  const proof = describeArchive(archive, report.arch)
  assert.deepEqual(proof.descriptor, report.manifest, "Native archive does not match its tested manifest")
  const references = [proof.configDescriptor, ...proof.layers, proof.descriptor]
  const paths = new Map()
  for (const ref of references) {
    assert.match(ref.digest, /^sha256:[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(ref.size) && ref.size > 0 && ref.size <= 10_000_000_000, "OCI layer exceeds limits")
    paths.set(ref.digest, "blobs/sha256/" + ref.digest.slice(7))
  }
  execFileSync("tar", ["-xf", archive, "-C", directory, "--", ...paths.values()])
  for (const ref of references) {
    const path = join(directory, paths.get(ref.digest))
    const stat = lstatSync(path)
    assert.ok(stat.isFile(), "OCI archive member is not a regular file")
    assert.equal(stat.size, ref.size)
    assert.equal(await fileDigest(path), ref.digest)
  }
  return { proof, directory, paths }
}

/** Upload exact verified config and layers, then the original child manifest by digest. */
export function pushChild({ proof, directory, paths }) {
  for (const ref of [proof.configDescriptor, ...proof.layers]) {
    const uploaded = JSON.parse(oras(["blob", "push", "--descriptor", repository + "@" + ref.digest, join(directory, paths.get(ref.digest))]))
    assert.equal(uploaded.digest, ref.digest)
    assert.equal(uploaded.size, ref.size)
  }
  const manifest = proof.descriptor
  const child = repository + "@" + manifest.digest
  const uploaded = JSON.parse(oras(["manifest", "push", "--descriptor", "--media-type", manifestMediaType, child, join(directory, paths.get(manifest.digest))]))
  assert.equal(uploaded.digest, manifest.digest)
  const readback = describe(child)
  assert.equal(readback.digest, manifest.digest)
  assert.equal(readback.size, manifest.size)
  assert.equal(readback.mediaType, manifest.mediaType)
}

/** Publish an exact index only from its expected tag state and verify the returned and observed digests. */
export function writeIndex(tag, bytes, previous) {
  const intended = digest(bytes)
  const before = tagDigest(tag)
  if (before === intended) return intended
  assert.equal(before, previous, "Conflicting image tag " + tag)
  const ref = repository + ":" + tag
  const uploaded = JSON.parse(oras(["manifest", "push", "--descriptor", "--media-type", indexMediaType, ref, "-"], { input: bytes }))
  assert.equal(uploaded.digest, intended)
  const observed = describe(ref)
  assert.equal(observed.digest, intended)
  assert.equal(observed.size, bytes.length)
  return intended
}

/** Archive one explicitly identified, required public source file when its upstream access is uncertain. */
export async function archiveSource({ url }) {
  const address = new URL(url)
  assert.equal(address.protocol, "https:")
  const directory = mkdtempSync(join(tmpdir(), "mm-source-"))
  try {
    const file = join(directory, "source")
    const response = await fetch(address, { signal: AbortSignal.timeout(60_000) })
    assert.ok(response.ok && response.body, "Could not download the required source")
    await pipeline(Readable.fromWeb(response.body), createWriteStream(file))
    const size = lstatSync(file).size
    assert.ok(size > 0 && size <= 10_000_000_000, "Source archive exceeds limits")
    const hash = await fileDigest(file)
    const tag = "source-" + hash.slice(7)
    const ref = repository + ":" + tag
    if (tagDigest(tag) === null) {
      oras(["push", ref, "source:application/octet-stream"], { cwd: directory })
    }
    const check = join(directory, "manifest.json")
    oras(["manifest", "fetch", "--output", check, ref])
    const { layers } = JSON.parse(readFileSync(check))
    assert.equal(layers.length, 1)
    assert.equal(layers[0].digest, hash)
    assert.equal(layers[0].size, size)
    return ref
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Match a missing reference only from a specific response after the intended registry was reached. */
function referenceMissing(error) {
  const stderr = String(error.stderr ?? "")
  return /(?:MANIFEST_UNKNOWN|NAME_UNKNOWN)\b/i.test(stderr)
    || (stderr.includes(repository) && /\b(?:404 Not Found|not found)\b/i.test(stderr))
}

/** Return whether a verified native manifest already exists in the authorised repository. */
export function hasChild(manifest) {
  let found
  try {
    found = describe(repository + "@" + manifest.digest)
  } catch (error) {
    if (referenceMissing(error)) return false
    throw error
  }
  assert.equal(found.digest, manifest.digest)
  assert.equal(found.size, manifest.size)
  assert.equal(found.mediaType, manifest.mediaType)
  return true
}

/** Recognise the GHCR response for the owner-verified new package during initial setup. */
export function missingSetupRepository(stderr) {
  return /^Error response from registry: name unknown: repository name not known to registry$/m.test(String(stderr).trim())
}

/** Initialise the proven new package or confirm its previously created empty state without overwriting it. */
export function initialiseHistory() {
  let known
  try {
    known = tags()
  } catch (error) {
    if (!referenceMissing(error) && !missingSetupRepository(error.stderr)) throw error
    known = new Set()
  }
  assert.ok(known.size === 0 || (known.size === 1 && known.has("state")), "Setup found unexpected package contents")
  const expected = { releases: [], pending: null }
  if (known.has("state")) {
    assert.deepEqual(readHistory().state, expected, "Setup must preserve existing release history")
  } else {
    writeHistory(expected, null)
  }
}
