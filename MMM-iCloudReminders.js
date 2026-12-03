// SPDX-License-Identifier: GPL-3.0-or-later

const MAX_TIMER_DELAY_MS = 2_147_483_647

Module.register("MMM-iCloudReminders", {
  defaults: {
    account: null,
    lists: null,
    listColors: {},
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

  /** @returns {string[]} Stylesheet filenames for MagicMirror to load for this module. */
  getStyles() {
    return ["MMM-iCloudReminders.css"]
  },

  /** Initialise display state from this.config and schedule polling, or store a CONFIG error for getDom(). */
  start() {
    const {
      account, lists, listColors, initialDelayMs, refreshIntervalMs, showCompleted, sortOrder, maxReminders,
      showListTitles, showNotes, showUrl, showDueDate, showDueTime, width, wrapNotes, wrapUrl,
    } = this.config
    const selectors = Array.isArray(lists) ? [...lists] : [lists]
    this.groups = null
    this.error = null
    this.pendingRequestId = null
    if (typeof account !== "string" || !account.trim() || selectors.length === 0
      /** Return the trimmed selector string, or false for a non-string. An empty string fails validation. */
      || !selectors.every(selector => typeof selector === "string" && selector.trim())) {
      this.error = { code: "CONFIG", message: "Set an account alias and at least one list title or full ID." }
      return
    }

    const colorsPrototype = listColors !== null && typeof listColors === "object"
      ? Object.getPrototypeOf(listColors)
      : undefined
    if ((colorsPrototype !== Object.prototype && colorsPrototype !== null)
      /** Return true if this own key names an exact selector and its value is a browser-supported CSS colour. */
      || !Reflect.ownKeys(listColors).every((key) => {
        if (!selectors.includes(key)) return false
        const color = listColors[key]
        // A property that takes two colours rules out property-wide keywords such as inherit.
        return typeof color === "string" && color.trim() && CSS.supports("color", color)
          && CSS.supports("border-color", `${color} transparent`)
      })) {
      this.error = { code: "CONFIG", message: "Set listColors to an object mapping configured list selectors to CSS colours." }
      return
    }
    this.selectors = selectors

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

    /** Request a refresh with this instance’s configured list and display options. */
    const tick = () => this.requestRefresh(account, selectors, showCompleted, sortOrder, maxReminders)
    /** Start the periodic timer and request the first refresh when the initial delay expires. */
    setTimeout(() => {
      setInterval(tick, refreshIntervalMs)
      tick()
    }, initialDelayMs)
  },

  /**
   * Send a refresh to the helper and arm its watchdog if this instance has no pending read.
   * @param {string} account - Alias from the host account map.
   * @param {string[]} selectors - List titles or full IDs, in configured order.
   * @param {boolean} showCompleted - Include finished reminders in the selection.
   * @param {"manual"|"title"|"date"} sortOrder - Ranking to apply before selecting rows.
   * @param {number} maxReminders - Maximum rows across all selected lists.
   */
  requestRefresh(account, selectors, showCompleted, sortOrder, maxReminders) {
    if (this.pendingRequestId !== null) return

    // getRandomValues also works on mirrors served over plain HTTP.
    this.pendingRequestId = crypto.getRandomValues(new Uint32Array(4)).join("-")
    this.queueNoticeReceived = false
    // Allow 90 seconds for the read, five for termination and five for delivery.
    this.armWatchdog(100_000)
    this.sendSocketNotification("ICLOUD_REMINDERS_REFRESH", {
      instanceId: this.identifier, requestId: this.pendingRequestId, account, lists: selectors, showCompleted, sortOrder, maxReminders,
    })
  },

  /**
   * Replace the pending request’s timer. Expiry records TIMEOUT and redraws the instance.
   * @param {number} waitMs - Total milliseconds allowed from now, including any queue time.
   */
  armWatchdog(waitMs) {
    clearTimeout(this.watchdog)
    const requestId = this.pendingRequestId
    // A large queue can exceed the browser's signed 32-bit timer limit.
    const delay = Math.min(waitMs, MAX_TIMER_DELAY_MS)
    /** On expiry, rearm for any remaining delay or finish the matching request with a timeout. */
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

  /** Clear the pending request and its timer, then redraw the instance. */
  finishRequest() {
    clearTimeout(this.watchdog)
    this.watchdog = null
    this.pendingRequestId = null
    this.updateDom()
  },

  /**
   * Apply a matching helper reply to this instance’s watchdog or display state.
   * @param {string} notification - Socket message name identifying a queue notice, result or error.
   * @param {object} payload - Instance and request IDs plus waitMs, {groups, listCount}, or {code, message}, respectively.
   */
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

  /** @returns {HTMLDivElement} A new reminder grid showing the current rows, loading or empty state, and any error. */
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
      const { listColors, showListTitles, showNotes, showUrl, showDueDate, showDueTime, wrapNotes, wrapUrl } = this.config
      const showHeading = showListTitles === true || (showListTitles === "auto" && this.listCount >= 2)
      for (const group of this.groups) {
        const list = document.createElement("div")
        list.className = "reminder-group"
        // The helper keeps the first selector’s original index, even when a preceding group is absent.
        const selector = this.selectors[group.selectorIndex]
        if (Object.hasOwn(listColors, selector)) list.style.setProperty("--reminder-list-color", listColors[selector])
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
