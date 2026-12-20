// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { digest, readPin, resolveBase } from "./base.mjs"

const inputKeys = ["baseDigest", "dockerfileHash", "lockHash"]

/** Resolve the base and build inputs for the checked-out commit without reading release history. */
export function resolveInputs({ selection, commit, transitionRetired = false }, readFile = readFileSync, inspect) {
  assert.match(commit, /^[0-9a-f]{40}$/)
  const pin = readPin(readFile("requirements.txt", "utf8"))
  const { baseDigest, baseReference, children } = resolveBase({ selection, pin, transitionRetired }, inspect)
  const inputs = {
    baseDigest,
    dockerfileHash: digest(readFile("docker/Dockerfile")),
    lockHash: digest(readFile("docker/requirements.lock")),
  }
  return { commit, pin, baseReference, children, inputs }
}

/** Choose validation, recovery, build or skip using only the requested selection and its saved inputs. */
export function choose({ selection, validation = false, force = false }, readState, resolve) {
  assert.ok(selection === "target" || selection === "transition", "Unsupported image selection")
  assert.ok(typeof validation === "boolean" && typeof force === "boolean", "Expected boolean selection flags")
  if (validation) {
    assert.equal(selection, "target", "Read-only validation uses the target")
    return { ...resolve(), selection, action: "validate" }
  }

  const state = readState()
  assert.ok(state && Array.isArray(state.releases) && Object.hasOwn(state, "pending"), "Missing or invalid release history")
  if (state.pending !== null) {
    assert.equal(state.pending?.selection, selection, "Reconcile the pending selection before starting another")
    return { selection, action: "resume" }
  }

  const candidate = resolve()
  const previous = state.releases.findLast(
    /** Select a completed success for this selection as the only comparison point. */
    release => release.selection === selection && release.outcome === "success",
  )
  for (const key of inputKeys) {
    assert.match(candidate.inputs[key], /^sha256:[0-9a-f]{64}$/)
    if (previous) assert.match(previous.inputs[key], /^sha256:[0-9a-f]{64}$/)
  }

  const unchanged = previous && inputKeys.every(
    /** Compare one of the three design inputs with the selected success. */
    key => candidate.inputs[key] === previous.inputs[key],
  )
  if (unchanged && !force) return { selection, action: "skip" }
  return { ...candidate, selection, action: "build" }
}

/** Choose validation, manual setup or a release using the workflow's explicit activation setting. */
export function routeFor({ event, automation, selection }, imageInputsChanged) {
  if (event === "workflow_dispatch") {
    if (selection === "setup") {
      assert.ok(!automation, "Registry setup is retired")
      return { selection, validation: false }
    }
    assert.ok(selection === "transition" || (automation && selection === "target"), "Unsupported manual release selection")
    return { selection, validation: false }
  }
  if (automation && (event === "schedule" || (event === "push" && imageInputsChanged()))) {
    return { selection: "target", validation: false }
  }
  return { selection: "target", validation: true }
}
