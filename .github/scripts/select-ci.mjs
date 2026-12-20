// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { trustRelease, output } from "./release-context.mjs"
import { readHistory } from "./registry.mjs"
import { choose, resolveInputs, routeFor } from "./select.mjs"

/** Select read-only target validation or one explicitly requested manual release action. */
function select() {
  const commit = process.env.GITHUB_SHA
  const event = process.env.GITHUB_EVENT_NAME

  /** Report whether the push changed the Dockerfile, lock or root pin used for automatic releases. */
  function imageInputsChanged() {
    const previous = process.env.MM_PREVIOUS_SHA
    assert.match(previous, /^[a-f0-9]{40}$/)
    const changed = spawnSync("git", [
      "diff",
      "--quiet",
      previous,
      commit,
      "--",
      "docker/Dockerfile",
      "docker/requirements.lock",
      "requirements.txt",
    ], { stdio: "inherit" })
    assert.ok(changed.status === 0 || changed.status === 1, "Could not compare image inputs for the main push")
    return changed.status === 1
  }
  const route = routeFor({
    event,
    automation: process.env.MM_AUTOMATION === "true",
    selection: process.env.MM_REQUEST,
  }, imageInputsChanged)
  if (!route.validation) trustRelease()
  if (route.selection === "setup") return { selection: route.selection, action: "setup", commit }
  const request = { ...route, commit, force: event === "workflow_dispatch" && process.env.MM_FORCE === "true" }
  let snapshot

  /** Read the public history only for a release candidate and retain its exact descriptor for Publish. */
  function state() {
    snapshot = readHistory()
    return snapshot.state
  }
  const candidate = choose(request, state, resolveInputs.bind(null, request))
  if (snapshot) {
    candidate.stateDigest = snapshot.digest
    if (candidate.action === "resume") {
      const { pending } = snapshot.state
      candidate.original = { commit: pending.commit, runId: pending.runId, runAttempt: pending.runAttempt, indexDigest: pending.indexDigest }
    }
  }
  return candidate
}

const candidate = select()
output("action", candidate.action)
output("candidate", candidate)
