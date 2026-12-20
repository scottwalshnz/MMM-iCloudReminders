// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { architectures } from "./base.mjs"
import { matchReports, publishReserved, reserve, sourceRepository } from "./publication.mjs"
import { archiveSource, login, pushChild, readHistory, tagDigest, tags, verifyArtifact, writeHistory, writeIndex } from "./registry.mjs"
import { sourceDescription } from "./sources.mjs"

/** Return the public GitHub main commit without credentials or a mutable local ref. */
function mainTip() {
  const lines = execFileSync("git", ["ls-remote", "--exit-code", sourceRepository + ".git", "refs/heads/main"], { encoding: "utf8" })
  const [commit, ref] = lines.trim().split("\t")
  assert.equal(ref, "refs/heads/main")
  assert.match(commit, /^[a-f0-9]{40}$/)
  return commit
}

/** Read an optional list of known required source files that need an archive in this release. */
function requiredCopies() {
  try {
    const entries = JSON.parse(process.env.MM_DOCKER_REQUIRED_SOURCE_COPIES || "[]")
    assert.ok(Array.isArray(entries))
    return entries
  } catch {
    console.warn("::warning::Required source copy settings are unreadable")
    return []
  }
}

/** Verify both build reports, reserve state and upload the permanent index from trusted main. */
async function publish() {
  assert.equal(process.env.GITHUB_REPOSITORY, "scottwalshnz/MMM-iCloudReminders")
  assert.equal(process.env.GITHUB_REF, "refs/heads/main")
  assert.notEqual(process.env.GITHUB_EVENT_NAME, "pull_request")
  const plan = JSON.parse(process.env.MM_SELECTION)
  assert.equal(plan.action, "build")
  assert.equal(plan.commit, process.env.GITHUB_SHA)
  const run = {
    runId: Number(process.env.GITHUB_RUN_ID),
    runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    comparedVersion: process.env.MM_COMPARED_VERSION,
  }
  assert.ok(Number.isSafeInteger(run.runId) && run.runId > 0)
  assert.ok(Number.isSafeInteger(run.runAttempt) && run.runAttempt > 0)
  const reports = {}
  const directories = {}
  const images = {}
  for (const arch of architectures) {
    const directory = join(process.env.RUNNER_TEMP, "mm-image-" + arch)
    directories[arch] = directory
    reports[arch] = JSON.parse(readFileSync(join(directory, "report.json")))
  }
  const versions = matchReports(plan, reports, run)
  for (const arch of architectures) {
    console.log("Verifying the tested " + arch + " OCI archive")
    images[arch] = await verifyArtifact(directories[arch], reports[arch])
  }

  login()
  const original = readHistory()
  assert.equal(original.digest, plan.stateDigest, "History differs from the selection run")
  assert.equal(original.state.pending, null, "Finish or abandon the pending publication first")
  assert.equal(mainTip(), plan.commit, "The source commit has moved on main")
  const description = await sourceDescription({
    commit: plan.commit,
    versions: { ...versions, certifi: reports.arm64.versions.certifi },
    baseRevision: reports.arm64.baseRevision === reports.amd64.baseRevision ? reports.arm64.baseRevision : null,
    pyicloudNotice: reports.arm64.versions.pyicloudNotice && reports.amd64.versions.pyicloudNotice,
    requiredCopies: requiredCopies(),
  }, { archive: archiveSource })
  const known = tags()
  /** Read an alias or permanent tag against the same complete listing. */
  function prior(tag) {
    return tagDigest(tag, known)
  }
  const pending = reserve({ state: original.state, plan, reports, run, description }, prior)
  assert.deepEqual(tags(), known, "Registry tags changed during reservation")
  assert.equal(mainTip(), plan.commit, "The source commit has moved on main")
  const written = writeHistory({ ...original.state, pending }, original.digest)
  assert.equal(mainTip(), plan.commit, "The source commit has moved during reservation")
  publishReserved(written, pending, images, { pushChild, writeIndex })
  console.log(pending.tag + " at " + pending.indexDigest)
  appendFileSync(process.env.GITHUB_OUTPUT, "verify=true\nindex_digest=" + pending.indexDigest + "\n")
}

await publish()
