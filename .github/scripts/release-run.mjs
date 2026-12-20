// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { architectures } from "./base.mjs"
import { reservedIndex } from "./publication.mjs"
import { completeHistory, matchAnonymous, observePublication, recoverAction } from "./recovery.mjs"
import { announceVerification, isFresh, mainTip, output, trustRelease } from "./release-context.mjs"
import { hasChild, initialiseHistory, login, pushChild, readHistory, tagDigest, tags, verifyArtifact, writeHistory, writeIndex } from "./registry.mjs"

/** Read platform and alias state using a single successful listing of the package tags. */
function observe(pending) {
  const known = tags()
  /** Resolve an index or alias from the same authenticated listing. */
  function listed(name) {
    return tagDigest(name, known)
  }
  return observePublication(pending, listed)
}

/** Finalise one outcome and report the accepted reference without a second state update. */
function finish(snapshot, outcome, observed) {
  const { state } = snapshot
  const { pending } = state
  writeHistory(completeHistory(state, pending, outcome, observed), snapshot.digest)
  console.log(outcome + " " + pending.tag + " " + pending.indexDigest)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = "Release " + outcome + " for `" + pending.tag + "` at `" + pending.indexDigest + "`.\n"
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  }
}

/** Verify the state and original pending run, independently of the recovery dispatch's SHA. */
function originalSnapshot(plan) {
  assert.equal(plan.action, "resume")
  assert.ok(plan.original)
  const snapshot = readHistory()
  assert.equal(snapshot.digest, plan.stateDigest, "Release history changed since selection")
  assert.ok(snapshot.state.pending, "The original reservation is missing")
  const { selection, commit, runId, runAttempt, indexDigest } = snapshot.state.pending
  assert.equal(selection, plan.selection)
  assert.deepEqual({ commit, runId, runAttempt, indexDigest }, plan.original, "Original reservation changed")
  return snapshot
}

/** Finish a terminal result, hand off existing index verification or return false to restore missing bytes. */
function decide(snapshot, observed) {
  const { pending } = snapshot.state
  const alreadyMoved = observed.moved.length > 0 && observed.remaining.length === 0
  const action = recoverAction(observed, alreadyMoved ? undefined : isFresh(pending))
  if (action === "restore") return false
  if (action === "verify") announceVerification(snapshot)
  else finish(snapshot, action, observed)
  return true
}

/** Read trusted original run metadata or artifact availability with the job's Actions read permission. */
async function actions(path) {
  const response = await fetch("https://api.github.com/repos/scottwalshnz/MMM-iCloudReminders/actions/" + path, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + process.env.GITHUB_TOKEN,
    },
    signal: AbortSignal.timeout(20_000),
  })
  assert.ok(response.ok, "Original Actions metadata could not be verified (HTTP " + response.status + ")")
  return response.json()
}

/** Return exact artifact IDs for missing platforms, or null when a complete listing proves a loss. */
async function availableArtifacts(pending, missing) {
  const base = "runs/" + pending.runId
  const run = await actions(base + "/attempts/" + pending.runAttempt)
  assert.equal(run.id, pending.runId)
  assert.equal(run.run_attempt, pending.runAttempt)
  assert.equal(run.head_sha, pending.commit)
  assert.equal(run.head_branch, "main")
  assert.equal(run.head_repository.full_name, process.env.GITHUB_REPOSITORY)
  assert.equal(run.path.split("@")[0], ".github/workflows/docker-image.yml")
  assert.ok(["workflow_dispatch", "push", "schedule"].includes(run.event))
  const result = {}
  for (const arch of missing) {
    const name = "mm-image-" + arch + "-" + pending.runAttempt
    const list = await actions(base + "/artifacts?per_page=100&name=" + name)
    assert.ok(Array.isArray(list.artifacts) && list.artifacts.length === list.total_count && list.total_count <= 1)
    if (!list.artifacts.length || list.artifacts[0].expired === true) return null
    const [artifact] = list.artifacts
    assert.equal(artifact.name, name)
    assert.equal(artifact.workflow_run.id, pending.runId)
    assert.equal(artifact.workflow_run.head_sha, pending.commit)
    assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0)
    result[arch] = artifact.id
  }
  return result
}

/** Check which exact manifests already exist in GHCR after an interrupted publication. */
function missingChildren(pending) {
  const missing = []
  for (const arch of architectures) {
    if (!hasChild(pending.reports[arch].manifest)) missing.push(arch)
  }
  return missing
}

/** Recover the permanent index without touching aliases and start read-only verification. */
function recoverIndex(snapshot) {
  const { pending } = snapshot.state
  assert.equal(readHistory().digest, snapshot.digest, "Release history changed before index recovery")
  assert.ok(isFresh(pending), "Release became stale before index recovery")
  assert.equal(writeIndex(pending.tag, reservedIndex(pending), null), pending.indexDigest)
  announceVerification(snapshot)
}

/** Handle trusted setup or decide how to recover before requesting any historical artifacts. */
async function prepare(plan) {
  if (plan.action === "build") return
  login()
  if (plan.action === "setup") {
    assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch")
    assert.equal(mainTip(), plan.commit)
    initialiseHistory()
    console.log("Verified empty GHCR release history")
    return
  }
  const snapshot = originalSnapshot(plan)
  const { pending } = snapshot.state
  const observed = observe(pending)
  if (decide(snapshot, observed)) return

  const missing = missingChildren(pending)
  if (missing.length === 0) {
    recoverIndex(snapshot)
    return
  }
  const artifacts = await availableArtifacts(pending, missing)
  if (!artifacts) {
    finish(snapshot, "abandoned", observed)
    return
  }
  output("restore", "true")
  output("original_run", String(pending.runId))
  for (const arch of missing) output("restore_" + arch, String(artifacts[arch]))
}

/** Recover only missing manifests from the exact original artifacts and preserve the saved revision. */
async function restore(plan) {
  login()
  const snapshot = originalSnapshot(plan)
  const { pending } = snapshot.state
  if (decide(snapshot, observe(pending))) return
  const images = []
  for (const arch of missingChildren(pending)) {
    const directory = join(process.env.RUNNER_TEMP, "restore-" + arch)
    const report = JSON.parse(readFileSync(join(directory, "report.json")))
    assert.deepEqual(report, pending.reports[arch], "Original archive report differs from the reservation")
    images.push(await verifyArtifact(directory, report))
  }
  assert.equal(readHistory().digest, snapshot.digest, "Release history changed before restore")
  assert.ok(isFresh(pending), "Release became stale before restore")
  for (const image of images) pushChild(image)
  recoverIndex(snapshot)
}

/** Promote only the two proven anonymous children, reading registry state before each eligible alias write. */
function promote() {
  login()
  const spec = JSON.parse(process.env.MM_VERIFY_SPEC)
  const original = readHistory()
  assert.equal(original.digest, spec.stateDigest, "Release history changed after verification")
  const { pending } = original.state
  assert.equal(pending.indexDigest, spec.index)
  matchAnonymous(pending, JSON.parse(process.env.MM_VERIFY_ARM64 || "null"), JSON.parse(process.env.MM_VERIFY_AMD64 || "null"))
  const index = reservedIndex(pending)
  for (;;) {
    const snapshot = readHistory()
    assert.equal(snapshot.digest, original.digest, "Release history changed during promotion")
    const observed = observe(pending)
    assert.ok(observed.published, "The verified permanent index is missing")
    const allMoved = observed.moved.length > 0 && observed.remaining.length === 0
    if (allMoved) {
      finish(snapshot, "success", observed)
      return
    }
    if (!isFresh(pending)) {
      finish(snapshot, recoverAction(observed, false), observed)
      return
    }
    const [next] = observed.remaining
    if (!next) {
      finish(snapshot, "success", observed)
      return
    }
    assert.equal(writeIndex(next.tag, index, next.previous), pending.indexDigest)
  }
}

trustRelease()
const operation = process.argv[2]
if (operation === "promote") promote()
else {
  const plan = JSON.parse(process.env.MM_SELECTION)
  if (operation === "prepare") await prepare(plan)
  else {
    assert.equal(operation, "restore")
    await restore(plan)
  }
}
