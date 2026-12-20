// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { digest, rollingTag, upstream } from "./base.mjs"
import { reservedIndex, sourceRepository } from "./publication.mjs"

/** Restrict trusted release operations to the module's main branch and supported events. */
export function trustRelease() {
  assert.equal(process.env.GITHUB_REPOSITORY, "scottwalshnz/MMM-iCloudReminders")
  assert.equal(process.env.GITHUB_REF, "refs/heads/main")
  assert.ok(["workflow_dispatch", "push", "schedule"].includes(process.env.GITHUB_EVENT_NAME), "Unexpected release event")
}

/** Return the current GitHub main commit without relying on the checked-out ref. */
export function mainTip() {
  const raw = execFileSync("git", ["ls-remote", "--exit-code", sourceRepository + ".git", "refs/heads/main"], { encoding: "utf8" })
  const [commit, ref] = raw.trim().split("\t")
  assert.equal(ref, "refs/heads/main")
  assert.match(commit, /^[a-f0-9]{40}$/)
  return commit
}

/** Return whether the reserved commit and, for target, the upstream index are still current. */
export function isFresh(pending) {
  if (mainTip() !== pending.commit) return false
  if (pending.selection === "transition") return true
  assert.equal(pending.selection, "target")
  const raw = execFileSync("docker", ["buildx", "imagetools", "inspect", "--raw", upstream + ":" + rollingTag])
  return digest(raw) === pending.inputs.baseDigest
}

/** Send one checked job output, encoding structured data on a single line for GitHub Actions. */
export function output(name, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  assert.ok(!/[\r\n]/.test(text), "Workflow output must be one line")
  appendFileSync(process.env.GITHUB_OUTPUT, name + "=" + text + "\n")
}

/** Hand the exact saved index and original tested adapter and platform reports to anonymous verification. */
export function announceVerification(snapshot) {
  const { pending } = snapshot.state
  reservedIndex(pending)
  const specification = {
    stateDigest: snapshot.digest,
    commit: pending.commit,
    index: pending.indexDigest,
    indexBase64: pending.indexBase64,
    reports: pending.reports,
  }
  output("verify", "true")
  output("index_digest", pending.indexDigest)
  output("verification", specification)
}
