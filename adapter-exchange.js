// SPDX-License-Identifier: GPL-3.0-or-later

const { spawn } = require("node:child_process")
const path = require("node:path")

const READ_TIMEOUT_MS = 90_000
const TERMINATION_GRACE_MS = 5_000
// MagicMirror can force quit after three seconds, including helper cleanup.
const SHUTDOWN_GRACE_MS = 1_000

const messages = {
  CONFIG: "Check the reminders settings and account configuration.",
  AUTH: "Sign in to iCloud on the mirror host.",
  LIST: "Check the selected reminder lists.",
  FETCH: "Check the iCloud connection and saved session.",
  DATA: "The reminders data could not be read.",
  TIMEOUT: "The reminders read timed out.",
}

function readError(code) {
  return Object.assign(new Error(messages[code]), { code })
}

function fullId(value, prefix) {
  return typeof value === "string" && value.startsWith(prefix) && value.length > prefix.length
}

const refFields = ["id", "scope", "zoneName", "zoneOwner"]

function validRef(ref) {
  return fullId(ref?.id, "List/") && Object.keys(ref).length === refFields.length
    && ["private", "shared"].includes(ref.scope) && typeof ref.zoneName === "string"
    && (ref.zoneOwner === null || typeof ref.zoneOwner === "string")
}

function validUtcTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value)) return false
  const instant = new Date(value)
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 19) === value.slice(0, 19)
}

function validReminder(row) {
  return fullId(row?.id, "Reminder/") && (row.parentId === null || fullId(row.parentId, "Reminder/"))
    && typeof row.title === "string" && (row.notes === null || typeof row.notes === "string")
    && (row.url === null || typeof row.url === "string")
    && typeof row.completed === "boolean" && typeof row.deleted === "boolean"
    && (row.dueAt === null || validUtcTimestamp(row.dueAt)) && typeof row.allDay === "boolean"
    && (row.timeZone === null || typeof row.timeZone === "string")
}

function sameRoute(left, right) {
  return refFields.every(field => left[field] === right[field])
}

function resolveLists(selectors, discovered) {
  const selected = []
  for (const selector of selectors) {
    let match
    if (selector.startsWith("List/")) {
      const matches = discovered.filter(list => list.ref.id === selector)
      if (matches.length !== 1) return null
      match = matches[0]
    } else {
      match = discovered.find(list => list.title === selector)
      if (!match) return null
    }
    if (!selected.some(list => sameRoute(list.ref, match.ref))) selected.push(match)
  }
  return selected
}

function validBatch(batch, ref) {
  return validRef(batch?.ref) && sameRoute(batch.ref, ref)
    && Array.isArray(batch.reminderIds) && batch.reminderIds.every(id => fullId(id, "Reminder/"))
    && Array.isArray(batch.reminders) && batch.reminders.every(validReminder)
}

function startRead({ account, lists, instanceId, requestId }, resolve, reject, signal) {
  const child = spawn("python3", [path.join(__dirname, "icloud_reminders.py")])
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  let partial = ""
  let op = "discover"
  let selected
  let result
  let errorCode
  let stopped = false
  let terminationTimer
  const deadline = setTimeout(() => abort("TIMEOUT"), READ_TIMEOUT_MS)

  function command(fields) {
    return JSON.stringify({ instanceId, requestId, op, ...fields }) + "\n"
  }

  function killIfRunning() {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
  }

  function shutdown() {
    if (stopped) killIfRunning()
    else abort("FETCH", SHUTDOWN_GRACE_MS)
  }

  function abort(code, graceMs = TERMINATION_GRACE_MS) {
    if (stopped) return
    stopped = true
    clearTimeout(deadline)
    reject(readError(code))
    if (!child.stdin.writableEnded) child.stdin.end()
    child.kill("SIGTERM")
    terminationTimer = setTimeout(killIfRunning, graceMs)
  }

  function receive(frame) {
    if (!op || frame?.instanceId !== instanceId || frame.requestId !== requestId
      || frame.op !== op || typeof frame.ok !== "boolean") {
      abort("DATA")
      return
    }
    if (!frame.ok) {
      if (typeof frame.code !== "string" || frame.code === "TIMEOUT" || !Object.hasOwn(messages, frame.code)) {
        abort("DATA")
        return
      }
      errorCode = frame.code
      op = null
      if (!child.stdin.writableEnded) child.stdin.end()
      return
    }
    if (op === "discover") {
      if (!Array.isArray(frame.lists) || !frame.lists.every(list => validRef(list?.ref) && typeof list.title === "string")) {
        abort("DATA")
        return
      }
      selected = resolveLists(lists, frame.lists)
      if (!selected) {
        errorCode = "LIST"
        op = null
        child.stdin.end()
        return
      }
      op = "fetch"
      child.stdin.end(command({ refs: selected.map(list => list.ref) }))
      return
    }

    if (!Array.isArray(frame.batches) || frame.batches.length !== selected.length
      || !frame.batches.every((batch, index) => validBatch(batch, selected[index].ref))) {
      abort("DATA")
      return
    }
    result = { lists: selected, batches: frame.batches }
    op = null
  }

  child.stderr.resume()
  child.stderr.on("error", () => abort("FETCH"))
  child.stdin.on("error", () => abort("FETCH"))
  child.stdout.on("error", () => abort("FETCH"))
  child.on("error", () => abort("FETCH"))
  child.stdout.on("data", (chunk) => {
    if (stopped) return
    try {
      const lines = decoder.decode(chunk, { stream: true }).split("\n")
      for (let index = 0; index < lines.length - 1; index++) {
        receive(JSON.parse(partial + lines[index]))
        if (stopped) return
        partial = ""
      }
      partial += lines.at(-1)
    } catch {
      abort("DATA")
    }
  })
  child.stdout.on("end", () => {
    try {
      if (partial + decoder.decode()) abort("DATA")
    } catch {
      abort("DATA")
    }
  })
  // Node may still deliver stdout after exit. Only close can confirm a complete read.
  child.once("close", (code) => {
    clearTimeout(deadline)
    clearTimeout(terminationTimer)
    signal?.removeEventListener("abort", shutdown)
    if (stopped) return
    if (errorCode) reject(readError(errorCode))
    else if (code !== 0) reject(readError("FETCH"))
    else if (result) resolve(result)
    else reject(readError("DATA"))
  })
  signal?.addEventListener("abort", shutdown, { once: true })
  if (signal?.aborted) shutdown()
  else child.stdin.write(command({ account }))
  return child
}

module.exports = { readError, startRead, maxReadMs: READ_TIMEOUT_MS + TERMINATION_GRACE_MS }
