/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2024 Dennis Rosenbaum (original MMM-Template)
 * Copyright (c) 2026 Scott Walsh (modifications)
 * Modified 2026-11-26: licensing notices.
 * Original MIT licence: LICENSES/MIT-Template.txt
 * GPLv3 licence: LICENSE
 */

const NodeHelper = require("node_helper")
const { readError, startRead, maxReadMs } = require("./adapter-exchange")

function requestKey({ instanceId, requestId }) {
  return JSON.stringify([instanceId, requestId])
}

module.exports = NodeHelper.create({

  start() {
    this.stopping = false
  },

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

  readLists(request, onQueued) {
    if (!request || typeof request.instanceId !== "string" || typeof request.requestId !== "string"
      || typeof request.account !== "string" || !request.account.trim() || !Array.isArray(request.lists)
      || request.lists.length === 0 || !request.lists.every(selector => typeof selector === "string" && selector.trim())
      || typeof request.showCompleted !== "boolean") {
      return Promise.reject(readError("CONFIG"))
    }

    const key = requestKey(request)
    this.pendingReads ??= new Map()
    const pending = this.pendingReads.get(key)
    if (pending) return pending

    const { promise, resolve, reject } = Promise.withResolvers()
    this.pendingReads.set(key, promise)
    // Keep the pair registered through child close, even after an early error.
    const release = () => this.pendingReads.delete(key)
    this.queueRead(request.account, signal => startRead(request, resolve, reject, signal), onQueued)
      .then(release, () => {
        reject(readError("FETCH"))
        release()
      })
    return promise
  },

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

  startQueuedRead(account, queue) {
    const job = queue[0]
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
      // Keep the saved session occupied until the child and its stdio close.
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

  async socketNotificationReceived(notification, payload) {
    if (notification !== "ICLOUD_REMINDERS_REFRESH" || typeof payload?.instanceId !== "string"
      || typeof payload.requestId !== "string") return
    if (this.pendingReads?.has(requestKey(payload))) return

    const { instanceId, requestId, showCompleted } = payload
    let data
    try {
      data = await this.readLists(payload, (jobsAhead) => {
        // Include this read and allow five seconds for delivery to the browser.
        const waitMs = (jobsAhead + 1) * maxReadMs + 5_000
        this.sendSocketNotification("ICLOUD_REMINDERS_QUEUED", { instanceId, requestId, waitMs })
      })
    } catch (cause) {
      const { code, message } = readError(cause.code)
      this.sendSocketNotification("ICLOUD_REMINDERS_ERROR", { instanceId, requestId, code, message })
      return
    }

    const groups = []
    for (const [index, batch] of data.batches.entries()) {
      const rowsById = new Map(batch.reminders.map(row => [row.id, row]))
      const rows = [...rowsById.values()]
        .filter(row => !row.deleted && (showCompleted || !row.completed))
        .map(({ title, completed }) => ({ title, completed }))
      if (rows.length) groups.push({ listTitle: data.lists[index].title, rows })
    }
    this.sendSocketNotification("ICLOUD_REMINDERS_RESULT", { instanceId, requestId, listCount: data.lists.length, groups })
  },
})
