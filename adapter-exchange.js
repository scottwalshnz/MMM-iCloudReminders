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

/**
 * @param {string} code - Public failure category such as AUTH, DATA or TIMEOUT.
 * @returns {Error} Error with that code and its corresponding mirror-safe message.
 */
function readError(code) {
  return Object.assign(new Error(messages[code]), { code })
}

/**
 * @param {*} value - Candidate record ID from the adapter.
 * @param {string} prefix - Required record prefix, such as "List/" or "Reminder/".
 * @returns {boolean} Whether the string starts with the prefix and has a nonempty suffix.
 */
function fullId(value, prefix) {
  return typeof value === "string" && value.startsWith(prefix) && value.length > prefix.length
}

const refFields = ["id", "scope", "zoneName", "zoneOwner"]

/** Return true if ref is a list reference with a full ID, private/shared scope, zone name and nullable zone owner. */
function validRef(ref) {
  return fullId(ref?.id, "List/") && Object.keys(ref).length === refFields.length
    && ["private", "shared"].includes(ref.scope) && typeof ref.zoneName === "string"
    && (ref.zoneOwner === null || typeof ref.zoneOwner === "string")
}

/** Return true if value is a UTC timestamp string with a valid calendar date, seconds and up to three fractional-second digits. */
function validUtcTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value)) return false
  const instant = new Date(value)
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 19) === value.slice(0, 19)
}

/** Return true if row has a full reminder ID and valid parent, display, status and due fields for the helper. */
function validReminder(row) {
  return fullId(row?.id, "Reminder/") && (row.parentId === null || fullId(row.parentId, "Reminder/"))
    && typeof row.title === "string" && (row.notes === null || typeof row.notes === "string")
    && (row.url === null || typeof row.url === "string")
    && typeof row.completed === "boolean" && typeof row.deleted === "boolean"
    && (row.dueAt === null || validUtcTimestamp(row.dueAt)) && typeof row.allDay === "boolean"
    && (row.timeZone === null || typeof row.timeZone === "string")
}

/** Return true if list references left and right match on all four fields (ID, scope, zone name and zone owner). */
function sameRoute(left, right) {
  /** Return true if left and right contain the same value for this field name. */
  return refFields.every(field => left[field] === right[field])
}

/**
 * @param {string[]} selectors - List titles or full IDs, in configured order.
 * @param {Array<{ref: object, title: string}>} discovered - Lists returned by the adapter in discovery order.
 * @returns {?Array<{ref: object, title: string, selectorIndex: number}>} First matching list per route with its original selector index, or null for a missing match or ambiguous ID.
 */
function resolveLists(selectors, discovered) {
  const selected = []
  for (const [selectorIndex, selector] of selectors.entries()) {
    let match
    if (selector.startsWith("List/")) {
      /** Return true if this discovered list has the requested full ID. */
      const matches = discovered.filter(list => list.ref.id === selector)
      if (matches.length !== 1) return null
      match = matches[0]
    } else {
      /** Return true if the discovered list’s title equals the selector. */
      match = discovered.find(list => list.title === selector)
      if (!match) return null
    }
    /** Test whether a previously selected list uses the matched route. */
    if (!selected.some(list => sameRoute(list.ref, match.ref))) selected.push({ ...match, selectorIndex })
  }
  return selected
}

/**
 * @param {*} batch - Adapter reply entry containing a list reference, ordered reminder IDs and reminder records.
 * @param {object} ref - Discovered list reference requested at this batch position.
 * @returns {boolean} Whether the route matches and both arrays contain valid entries.
 */
function validBatch(batch, ref) {
  return validRef(batch?.ref) && sameRoute(batch.ref, ref)
    /** Return true if this manual-order entry is a full reminder ID. */
    && Array.isArray(batch.reminderIds) && batch.reminderIds.every(id => fullId(id, "Reminder/"))
    && Array.isArray(batch.reminders) && batch.reminders.every(validReminder)
}

/**
 * Run discovery and fetch in one Python process.
 * @param {object} request - account is the host alias, lists are ordered selectors, and instanceId and requestId tag both operations.
 * @param {Function} resolve - Receives {lists, batches} in matching order after a successful child close.
 * @param {Function} reject - Receives an Error with a public read code on failure.
 * @param {AbortSignal} [signal] - Requests termination during helper shutdown.
 * @returns {ChildProcess} The running adapter. The queue uses its close event to release the account.
 */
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
  /** Abort the adapter read when its execution deadline expires. */
  const deadline = setTimeout(() => abort("TIMEOUT"), READ_TIMEOUT_MS)

  /** Return a newline-terminated JSON command combining operation-specific fields with this read’s IDs and current operation. */
  function command(fields) {
    return JSON.stringify({ instanceId, requestId, op, ...fields }) + "\n"
  }

  /** Force the adapter to exit if it is still running. */
  function killIfRunning() {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
  }

  /** On helper shutdown, terminate the adapter or force it to exit if termination has already begun. */
  function shutdown() {
    if (stopped) killIfRunning()
    else abort("FETCH", SHUTDOWN_GRACE_MS)
  }

  /**
   * Reject the current read once and terminate its child.
   * @param {string} code - Public failure code delivered to the caller.
   * @param {number} [graceMs=5000] - Milliseconds to allow for termination before forcing a still-running child to exit.
   */
  function abort(code, graceMs = TERMINATION_GRACE_MS) {
    if (stopped) return
    stopped = true
    clearTimeout(deadline)
    reject(readError(code))
    if (!child.stdin.writableEnded) child.stdin.end()
    child.kill("SIGTERM")
    terminationTimer = setTimeout(killIfRunning, graceMs)
  }

  /**
   * Send the fetch command, retain the terminal result or error, or abort on invalid data.
   * @param {object} frame - Decoded discover or fetch reply with its request IDs, operation and success flag.
   */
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
      /** Check that a discovered list has a valid route and a text title. */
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
      /** Return the selected list’s {id, scope, zoneName, zoneOwner} reference for fetch. */
      child.stdin.end(command({ refs: selected.map(list => list.ref) }))
      return
    }

    if (!Array.isArray(frame.batches) || frame.batches.length !== selected.length
      /** Return true if this batch is valid for the selected list at its zero-based index. */
      || !frame.batches.every((batch, index) => validBatch(batch, selected[index].ref))) {
      abort("DATA")
      return
    }
    result = { lists: selected, batches: frame.batches }
    op = null
  }

  child.stderr.resume()
  /** Fail the read if the adapter’s diagnostic stream errors. */
  child.stderr.on("error", () => abort("FETCH"))
  /** Fail the read if a command cannot be written to the adapter. */
  child.stdin.on("error", () => abort("FETCH"))
  /** Fail the read if the adapter’s reply stream errors. */
  child.stdout.on("error", () => abort("FETCH"))
  /** Fail the read on a child process error. */
  child.on("error", () => abort("FETCH"))
  /** Decode a stdout byte chunk, dispatch complete replies and retain any partial line. */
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
  /** Finish decoding stdout and reject a partial UTF-8 character or unterminated reply. */
  child.stdout.on("end", () => {
    try {
      if (partial + decoder.decode()) abort("DATA")
    } catch {
      abort("DATA")
    }
  })
  /** On close, use the exit code (null after a signal) and final reply to resolve or reject. Stdout can arrive after exit. */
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
