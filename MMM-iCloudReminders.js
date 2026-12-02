// SPDX-License-Identifier: GPL-3.0-or-later

const MAX_TIMER_DELAY_MS = 2_147_483_647

Module.register("MMM-iCloudReminders", {
  defaults: {
    account: null,
    lists: null,
    initialDelayMs: 10_000,
    refreshIntervalMs: 900_000,
    showCompleted: false,
    sortOrder: "manual",
    maxReminders: 10,
    showListTitles: "auto",
    showNotes: true,
    showUrl: true,
    showDueDate: true,
    showDueTime: false,
    width: "400px",
    wrapNotes: false,
    wrapUrl: false,
  },

  getStyles() {
    return ["MMM-iCloudReminders.css"]
  },

  start() {
    const {
      account, lists, initialDelayMs, refreshIntervalMs, showCompleted, sortOrder, maxReminders,
      showListTitles, showNotes, showUrl, showDueDate, showDueTime, width, wrapNotes, wrapUrl,
    } = this.config
    const selectors = Array.isArray(lists) ? [...lists] : [lists]
    this.groups = null
    this.error = null
    this.pendingRequestId = null
    if (typeof account !== "string" || !account.trim() || selectors.length === 0
      || !selectors.every(selector => typeof selector === "string" && selector.trim())) {
      this.error = { code: "CONFIG", message: "Set an account alias and at least one list title or full ID." }
      return
    }

    if (!Number.isInteger(initialDelayMs) || initialDelayMs < 0 || initialDelayMs > MAX_TIMER_DELAY_MS
      || !Number.isInteger(refreshIntervalMs) || refreshIntervalMs < 1 || refreshIntervalMs > MAX_TIMER_DELAY_MS) {
      this.error = { code: "CONFIG", message: "Set a valid initial delay and refresh interval." }
      return
    }

    if (typeof showCompleted !== "boolean") {
      this.error = { code: "CONFIG", message: "Set showCompleted to true or false." }
      return
    }

    if (!["manual", "title", "date"].includes(sortOrder)) {
      this.error = { code: "CONFIG", message: "Set sortOrder to manual, title or date." }
      return
    }

    if (!Number.isSafeInteger(maxReminders) || maxReminders < 0) {
      this.error = { code: "CONFIG", message: "Set maxReminders to a non-negative safe integer." }
      return
    }

    if (![true, false, "auto"].includes(showListTitles)) {
      this.error = { code: "CONFIG", message: "Set showListTitles to true, false or auto." }
      return
    }

    if (typeof showNotes !== "boolean") {
      this.error = { code: "CONFIG", message: "Set showNotes to true or false." }
      return
    }

    if (typeof showUrl !== "boolean") {
      this.error = { code: "CONFIG", message: "Set showUrl to true or false." }
      return
    }

    if (typeof showDueDate !== "boolean" || typeof showDueTime !== "boolean") {
      this.error = { code: "CONFIG", message: "Set showDueDate and showDueTime to true or false." }
      return
    }

    if (typeof width !== "string" || !CSS.supports("width", width)) {
      this.error = { code: "CONFIG", message: "Set width to a valid CSS width string." }
      return
    }

    if (typeof wrapNotes !== "boolean" || typeof wrapUrl !== "boolean") {
      this.error = { code: "CONFIG", message: "Set wrapNotes and wrapUrl to true or false." }
      return
    }

    const tick = () => this.requestRefresh(account, selectors, showCompleted, sortOrder, maxReminders)
    setTimeout(() => {
      setInterval(tick, refreshIntervalMs)
      tick()
    }, initialDelayMs)
  },

  requestRefresh(account, selectors, showCompleted, sortOrder, maxReminders) {
    if (this.pendingRequestId !== null) return

    // getRandomValues also works on mirrors served over plain HTTP.
    this.pendingRequestId = crypto.getRandomValues(new Uint32Array(4)).join("-")
    this.queueNoticeReceived = false
    this.armWatchdog(100_000)
    this.sendSocketNotification("ICLOUD_REMINDERS_REFRESH", {
      instanceId: this.identifier, requestId: this.pendingRequestId, account, lists: selectors, showCompleted, sortOrder, maxReminders,
    })
  },

  armWatchdog(waitMs) {
    clearTimeout(this.watchdog)
    const requestId = this.pendingRequestId
    // A large queue can exceed the browser's signed 32-bit timer limit.
    const delay = Math.min(waitMs, MAX_TIMER_DELAY_MS)
    this.watchdog = setTimeout(() => {
      if (this.pendingRequestId !== requestId) return
      if (delay < waitMs) {
        this.armWatchdog(waitMs - delay)
        return
      }
      this.error = { code: "TIMEOUT", message: "The reminders read timed out." }
      this.finishRequest()
    }, delay)
  },

  finishRequest() {
    clearTimeout(this.watchdog)
    this.watchdog = null
    this.pendingRequestId = null
    this.updateDom()
  },

  socketNotificationReceived(notification, payload) {
    if (!this.pendingRequestId || payload?.instanceId !== this.identifier || payload.requestId !== this.pendingRequestId) return
    if (notification === "ICLOUD_REMINDERS_QUEUED") {
      if (!this.queueNoticeReceived && Number.isSafeInteger(payload.waitMs) && payload.waitMs > 0) {
        this.queueNoticeReceived = true
        this.armWatchdog(payload.waitMs)
      }
      return
    }
    if (notification === "ICLOUD_REMINDERS_RESULT") {
      this.groups = payload.groups
      this.listCount = payload.listCount
      this.error = null
    } else if (notification === "ICLOUD_REMINDERS_ERROR") {
      this.error = { code: payload.code, message: payload.message }
    } else {
      return
    }
    this.finishRequest()
  },

  getDom() {
    const wrapper = document.createElement("div")
    wrapper.className = "reminder-grid"
    wrapper.style.width = typeof this.config.width === "string" ? this.config.width : ""
    if (this.error) {
      const error = document.createElement("div")
      error.className = "reminder-error"
      error.textContent = this.error.code + ": " + this.error.message
      wrapper.appendChild(error)
      // An empty array is a complete result. Only null means no read has succeeded.
      if (this.groups === null) return wrapper
      const stale = document.createElement("div")
      stale.className = "reminder-stale"
      stale.textContent = "Stale"
      wrapper.appendChild(stale)
    }

    if (this.groups === null) {
      wrapper.textContent = "Loading reminders…"
    } else if (this.groups.length === 0) {
      const empty = document.createElement("div")
      empty.textContent = this.config.showCompleted ? "No reminders." : "No incomplete reminders."
      wrapper.appendChild(empty)
    } else {
      const { showListTitles, showNotes, showUrl, showDueDate, showDueTime, wrapNotes, wrapUrl } = this.config
      const showHeading = showListTitles === true || (showListTitles === "auto" && this.listCount >= 2)
      for (const group of this.groups) {
        const list = document.createElement("div")
        list.className = "reminder-group"
        if (showHeading && group.rows.length > 0) {
          const heading = document.createElement("div")
          heading.className = "list-title"
          heading.textContent = group.listTitle
          list.appendChild(heading)
        }
        for (const row of group.rows) {
          const reminder = document.createElement("div")
          reminder.className = "reminder-row"
          reminder.style.setProperty("--reminder-depth", row.depth)
          if (row.completed) reminder.classList.add("is-completed")
          const text = document.createElement("div")
          text.className = "reminder-text"
          reminder.appendChild(text)
          const title = document.createElement("div")
          title.className = "reminder-title"
          title.textContent = row.title
          text.appendChild(title)
          const dueDate = showDueDate && row.dueDate
          const dueTime = showDueTime && row.dueTime
          if (dueDate || dueTime) {
            const due = document.createElement("div")
            due.className = "reminder-due"
            if (dueDate) {
              const date = document.createElement("span")
              date.className = "due-date"
              date.textContent = dueDate
              due.appendChild(date)
            }
            if (dueTime) {
              const time = document.createElement("span")
              time.className = "due-time"
              time.textContent = dueTime
              due.appendChild(time)
            }
            reminder.appendChild(due)
          }
          if (showNotes && row.notes) {
            const notes = document.createElement("div")
            notes.className = "reminder-notes"
            notes.classList.toggle("is-wrapped", wrapNotes)
            notes.textContent = row.notes
            text.appendChild(notes)
          }
          if (showUrl && row.url) {
            const url = document.createElement("div")
            url.className = "reminder-url"
            url.classList.toggle("is-wrapped", wrapUrl)
            url.textContent = row.url
            text.appendChild(url)
          }
          list.appendChild(reminder)
        }
        wrapper.appendChild(list)
      }
    }
    return wrapper
  },
})
