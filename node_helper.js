/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2024 Dennis Rosenbaum (original MMM-Template)
 * Copyright (c) 2026 Scott Walsh (modifications)
 * Modified 2026-11-26: licensing notices.
 * Original MIT licence: LICENSES/MIT-Template.txt
 * GPLv3 licence: LICENSE
 */

const NodeHelper = require("node_helper")
const { selectGroups } = require("./reminder-hierarchy")
const { readError, startRead, maxReadMs } = require("./adapter-exchange")

/**
 * @param {object} request - instanceId identifies the browser module and requestId identifies its refresh.
 * @returns {string} JSON-encoded ID pair used as the key for pending reads.
 */
function requestKey({ instanceId, requestId }) {
  return JSON.stringify([instanceId, requestId])
}

module.exports = NodeHelper.create({

  /** Allow the helper to accept refresh requests. */
  start() {
    this.stopping = false
  },

  /**
   * Stop accepting work, reject waiting jobs and abort active adapters.
   * @returns {Promise<Array>} Settlement results for the active jobs, or an empty array if none were running.
   */
  stop() {
    this.stopping = true
    const closing = []
    for (const queue of this.accountQueues?.values() ?? []) {
      for (const job of queue.splice(1)) job.reject(readError("FETCH"))
      const active = queue[0]
      active.controller.abort()
      closing.push(active.promise)
    }
    return Promise.allSettled(closing)
  },

  /**
   * Start or reuse a read for the same instance and request IDs.
   * @param {object} request - Routed refresh payload with account alias, list selectors, completion flag, sort mode and row cap.
   * @param {function(number): void} [onQueued] - Called with the number of same-account jobs ahead of this read.
   * @returns {Promise<{lists: Array, batches: Array}>} Selected lists and their reminder batches in matching order, or a rejection with a read error.
   */
  readLists(request, onQueued) {
    if (!request || typeof request.instanceId !== "string" || typeof request.requestId !== "string"
      || typeof request.account !== "string" || !request.account.trim() || !Array.isArray(request.lists)
      /** Return the trimmed title or ID for a string selector, or false for a non-string. An empty string fails validation. */
      || request.lists.length === 0 || !request.lists.every(selector => typeof selector === "string" && selector.trim())
      || typeof request.showCompleted !== "boolean" || !["manual", "title", "date"].includes(request.sortOrder)
      || !Number.isSafeInteger(request.maxReminders) || request.maxReminders < 0) {
      return Promise.reject(readError("CONFIG"))
    }

    const key = requestKey(request)
    this.pendingReads ??= new Map()
    const pending = this.pendingReads.get(key)
    if (pending) return pending

    const { promise, resolve, reject } = Promise.withResolvers()
    this.pendingReads.set(key, promise)
    /** Unregister the request IDs and report whether they were present. A running adapter retains them until close. */
    const release = () => this.pendingReads.delete(key)
    /** Start the adapter with the queue’s cancellation signal and return its child process. */
    this.queueRead(request.account, signal => startRead(request, resolve, reject, signal), onQueued)
      /** Reject the read and unregister its IDs if the queued job fails. */
      .then(release, () => {
        reject(readError("FETCH"))
        release()
      })
    return promise
  },

  /**
   * Serialise reads that share a saved session.
   * @param {string} account - Alias whose queue owns the session.
   * @param {function(AbortSignal): ChildProcess} startChild - Start and return the adapter child when the job reaches the front.
   * @param {function(number): void} [onQueued] - Receive the number of jobs ahead when queued.
   * @returns {Promise<void>} Resolves on child close. Rejects if the job cannot start or is discarded during shutdown.
   */
  queueRead(account, startChild, onQueued) {
    if (this.stopping) return Promise.reject(readError("FETCH"))
    this.accountQueues ??= new Map()
    let queue = this.accountQueues.get(account)
    if (!queue) {
      queue = []
      this.accountQueues.set(account, queue)
    }

    const job = { startChild, ...Promise.withResolvers() }
    queue.push(job)
    if (queue.length === 1) this.startQueuedRead(account, queue)
    else onQueued?.(queue.length - 1)
    return job.promise
  },

  /**
   * Start the first job and advance the queue when its adapter closes or fails to start.
   * @param {string} account - Alias used to remove the queue once empty.
   * @param {Array} queue - Live FIFO of waiting jobs with the active job at index zero.
   */
  startQueuedRead(account, queue) {
    const job = queue[0]
    /** Remove the finished job, then retire the account queue or start its next job. */
    const release = () => {
      queue.shift()
      if (queue.length === 0) {
        this.accountQueues.delete(account)
      } else {
        this.startQueuedRead(account, queue)
      }
    }

    try {
      job.controller = new AbortController()
      const child = job.startChild(job.controller.signal)
      /** Mark the job complete and release its saved session once the child and its streams close. */
      child.once("close", () => {
        job.resolve()
        release()
      })
    } catch (error) {
      job.reject(error)
      // A failed start produced no child to wait for.
      queueMicrotask(release)
    }
  },

  /**
   * @param {string} notification - Socket message name. Only ICLOUD_REMINDERS_REFRESH starts a read.
   * @param {object} payload - Instance and request IDs, account alias, list selectors and row-selection options.
   * @returns {Promise<void>} Settles after broadcasting the result or error, or immediately for an ignored message.
   */
  async socketNotificationReceived(notification, payload) {
    if (notification !== "ICLOUD_REMINDERS_REFRESH" || typeof payload?.instanceId !== "string"
      || typeof payload.requestId !== "string") return
    if (this.pendingReads?.has(requestKey(payload))) return

    const { instanceId, requestId, showCompleted, sortOrder, maxReminders } = payload
    let data
    let groups
    try {
      /** Send the browser a wait allowance based on the number of jobs ahead of this read. */
      data = await this.readLists(payload, (jobsAhead) => {
        // Include this read and allow five seconds for delivery to the browser.
        const waitMs = (jobsAhead + 1) * maxReadMs + 5_000
        this.sendSocketNotification("ICLOUD_REMINDERS_QUEUED", { instanceId, requestId, waitMs })
      })
      groups = selectGroups(data, showCompleted, maxReminders, sortOrder)
    } catch (cause) {
      const { code, message } = readError(cause.code)
      this.sendSocketNotification("ICLOUD_REMINDERS_ERROR", { instanceId, requestId, code, message })
      return
    }

    this.sendSocketNotification("ICLOUD_REMINDERS_RESULT", { instanceId, requestId, listCount: data.lists.length, groups })
  },
})
