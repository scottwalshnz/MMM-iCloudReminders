/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2024 Dennis Rosenbaum (original MMM-Template)
 * Copyright (c) 2026 Scott Walsh (modifications)
 * Modified 2026-11-26: licensing notices.
 * Original MIT licence: LICENSES/MIT-Template.txt
 * GPLv3 licence: LICENSE
 */

const NodeHelper = require("node_helper")
const { fullId, readError, startRead } = require("./adapter-exchange")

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

  readLists(request) {
    if (!request || typeof request.instanceId !== "string" || typeof request.requestId !== "string"
      || typeof request.account !== "string" || !request.account.trim() || !Array.isArray(request.lists)
      || request.lists.length !== 1 || !fullId(request.lists[0], "List/")) {
      return Promise.reject(readError("CONFIG"))
    }

    // A read can fail before close. The queue still owns the session until close.
    return new Promise((resolve, reject) => {
      this.queueRead(request.account, signal => startRead(request, resolve, reject, signal))
        .catch(() => reject(readError("FETCH")))
    })
  },

  queueRead(account, startChild) {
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

    const { instanceId, requestId } = payload
    let data
    try {
      data = await this.readLists(payload)
    } catch (cause) {
      const { code, message } = readError(cause.code)
      this.sendSocketNotification("ICLOUD_REMINDERS_ERROR", { instanceId, requestId, code, message })
      return
    }

    const rows = data.batches[0].reminders
      .filter(row => !row.completed && !row.deleted)
      .map(row => ({ title: row.title }))
    const groups = rows.length ? [{ listTitle: data.lists[0].title, rows }] : []
    this.sendSocketNotification("ICLOUD_REMINDERS_RESULT", { instanceId, requestId, listCount: 1, groups })
  },
})
