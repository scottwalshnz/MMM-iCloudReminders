/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2024 Dennis Rosenbaum (original MMM-Template)
 * Copyright (c) 2026 Scott Walsh (modifications)
 * Modified 2026-11-26: licensing notices.
 * Original MIT licence: LICENSES/MIT-Template.txt
 * GPLv3 licence: LICENSE
 */

const NodeHelper = require("node_helper")

module.exports = NodeHelper.create({

  queueRead(account, startChild) {
    this.accountQueues ??= new Map()
    let queue = this.accountQueues.get(account)
    if (!queue) {
      queue = []
      this.accountQueues.set(account, queue)
    }

    return new Promise((resolve, reject) => {
      queue.push({ startChild, resolve, reject })
      if (queue.length === 1) this.startQueuedRead(account, queue)
    })
  },

  startQueuedRead(account, queue) {
    const { startChild, resolve, reject } = queue[0]
    const release = () => {
      queue.shift()
      if (queue.length === 0) {
        this.accountQueues.delete(account)
      } else {
        this.startQueuedRead(account, queue)
      }
    }

    try {
      const child = startChild()
      // Keep the saved session occupied until the child and its stdio close.
      child.once("close", () => {
        resolve()
        release()
      })
    } catch (error) {
      reject(error)
      // A failed start produced no child to wait for.
      queueMicrotask(release)
    }
  },

  async socketNotificationReceived(notification, payload) {
    if (notification === "GET_RANDOM_TEXT") {
      const amountCharacters = payload.amountCharacters || 10
      const randomText = Array.from({ length: amountCharacters }, () => String.fromCharCode(Math.floor(Math.random() * 26) + 97)).join("")
      this.sendSocketNotification("EXAMPLE_NOTIFICATION", { text: randomText })
    }
  },
})
