// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { architectures, digest } from "./base.mjs"
import { compareVersions } from "./native-proof.mjs"

export const repository = "ghcr.io/scottwalshnz/mm-with-pyicloud"
export const sourceRepository = "https://github.com/scottwalshnz/MMM-iCloudReminders"
export const indexMediaType = "application/vnd.oci.image.index.v1+json"
export const manifestMediaType = "application/vnd.oci.image.manifest.v1+json"
export const imageChecks = ["archive", "runtime", "environment", "adapter", "mounts", "electron", "startup"]
const tagVersion = /^[0-9][0-9a-zA-Z.-]*$/

/** Validate the state envelope and return the parsed history without dropping any prior entries. */
export function history(state) {
  assert.ok(state && Array.isArray(state.releases) && Object.hasOwn(state, "pending"), "Invalid release history")
  assert.ok(state.pending === null || typeof state.pending === "object", "Invalid pending record")
  return state
}

/** Verify both native reports against the current selector, successful comparison and original Actions run. */
export function matchReports(plan, reports, { runId, runAttempt, comparedVersion }) {
  for (const arch of architectures) {
    const report = reports[arch]
    assert.ok(report, "Missing release report for " + arch)
    assert.equal(report.arch, arch)
    assert.equal(report.runId, runId, "Report run ID differs for " + arch)
    assert.equal(report.runAttempt, runAttempt, "Report run attempt differs for " + arch)
    assert.equal(report.commit, plan.commit)
    assert.equal(report.selection, plan.selection)
    assert.deepEqual(report.inputs, plan.inputs)
    assert.equal(report.baseChild, plan.children[arch].digest)
    assert.equal(report.versions.pyicloud, plan.pin)
    assert.ok(report.versions.python, "Missing Python version for " + arch)
    assert.deepEqual(report.checks, imageChecks)
    assert.deepEqual(report.manifest.platform, { os: "linux", architecture: arch })
    assert.equal(report.manifest.mediaType, manifestMediaType)
    assert.match(report.manifest.digest, /^sha256:[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(report.manifest.size) && report.manifest.size > 0)
  }
  const magicmirror = compareVersions(plan.selection, reports.arm64.versions.magicmirror, reports.amd64.versions.magicmirror)
  assert.equal(magicmirror, comparedVersion, "Reports do not match the version comparison")
  assert.notEqual(reports.arm64.manifest.digest, reports.amd64.manifest.digest)
  return { magicmirror, pyicloud: plan.pin }
}

/** Choose a permanent revision and eligible alias names from all outcomes for the installed version pair. */
export function allocate(state, selection, { magicmirror, pyicloud }) {
  history(state)
  assert.equal(state.pending, null, "Reconcile the pending release first")
  assert.ok(selection === "transition" || selection === "target")
  assert.match(magicmirror, tagVersion)
  assert.match(pyicloud, tagVersion)
  const version = "wolfi-electron-v" + magicmirror
  const prefix = version + "-pyicloud-" + pyicloud + "-r"
  const revisions = new Set()
  let last = 0
  let targetOwnsAlias = false
  for (const record of state.releases) {
    if (record.versions.magicmirror !== magicmirror) continue
    if (record.selection === "target" && ["success", "version-only"].includes(record.outcome)) {
      targetOwnsAlias = true
    }
    if (record.versions.pyicloud !== pyicloud) continue
    assert.ok(record.tag.startsWith(prefix), "Invalid permanent tag in history")
    const suffix = record.tag.slice(prefix.length)
    assert.match(suffix, /^[1-9][0-9]*$/)
    const revision = Number(suffix)
    assert.ok(Number.isSafeInteger(revision) && !revisions.has(revision), "Conflicting revision in history")
    revisions.add(revision)
    last = Math.max(last, revision)
  }
  assert.ok(Number.isSafeInteger(last + 1), "Revision exhausted")
  const aliases = selection === "target" ? [version, "wolfi-electron"] : (targetOwnsAlias ? [] : [version])
  return { tag: prefix + (last + 1), aliases }
}

/** Return the most recent recorded digest for the supplied alias, or null if the project never wrote it. */
function recordedAlias(state, alias) {
  for (let i = state.releases.length - 1; i >= 0; i--) {
    for (const observed of state.releases[i].aliases) {
      if (observed.tag === alias) return observed.digest
    }
  }
  return null
}

/** Reserve the exact annotated index and prior aliases. The caller owns checked registry reads and writes. */
export function reserve({ state, plan, reports, run, description }, readTag) {
  const versions = matchReports(plan, reports, run)
  const { tag, aliases } = allocate(state, plan.selection, versions)
  assert.equal(readTag(tag), null, "Permanent tag is already occupied")
  const intended = []
  for (const name of aliases) {
    const previous = readTag(name)
    assert.equal(previous, recordedAlias(state, name), "Unexpected existing alias " + name)
    intended.push({ tag: name, previous })
  }
  const manifests = [reports.arm64.manifest, reports.amd64.manifest]
  const annotations = {
    "org.opencontainers.image.version": tag,
    "org.opencontainers.image.source": sourceRepository,
    "org.opencontainers.image.description": description,
  }
  const index = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: indexMediaType, manifests, annotations }))
  return {
    tag,
    selection: plan.selection,
    commit: plan.commit,
    runId: run.runId,
    runAttempt: run.runAttempt,
    inputs: plan.inputs,
    versions,
    children: plan.children,
    reports,
    manifests,
    indexDigest: digest(index),
    indexBase64: index.toString("base64"),
    intended,
  }
}

/** Decode the original reserved index only after verifying that its digest matches the reservation. */
export function reservedIndex(pending) {
  const index = Buffer.from(pending.indexBase64, "base64")
  assert.equal(digest(index), pending.indexDigest, "Reserved index bytes changed")
  return index
}

/** Write the tested child manifests and the permanent index only after the exact reservation is recorded. */
export function publishReserved(snapshot, pending, images, registry) {
  assert.deepEqual(snapshot.state.pending, pending, "The intended reservation is not recorded")
  const index = reservedIndex(pending)
  for (const arch of architectures) {
    assert.deepEqual(images[arch].proof.descriptor, pending.reports[arch].manifest, "Artifact no longer matches the reservation")
  }
  for (const arch of architectures) {
    registry.pushChild(images[arch])
  }
  assert.equal(registry.writeIndex(pending.tag, index, null), pending.indexDigest)
}
