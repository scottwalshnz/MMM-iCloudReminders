// SPDX-License-Identifier: GPL-3.0-or-later

const { readError } = require("./adapter-exchange")

const titleCollator = new Intl.Collator()

/**
 * Find a reminder’s depth before filtering its ancestors.
 * @param {string} id - Full ID of the reminder to locate.
 * @param {Map} byId - All fetched rows for its list, keyed by full ID.
 * @param {Map} depths - Mutable cache of depths for this list, with null marking a path in progress.
 * @returns {number} Number of ancestors, starting at zero for a root.
 * @throws {Error} DATA if the parent chain is broken or cyclic.
 */
function originalDepth(id, byId, depths) {
  const path = []
  let ancestorId = id
  while (ancestorId !== null && !depths.has(ancestorId)) {
    const ancestor = byId.get(ancestorId)
    if (!ancestor) throw readError("DATA")
    path.push(ancestorId)
    // A second visit to an unfinished path identifies a cycle.
    depths.set(ancestorId, null)
    ancestorId = ancestor.parentId
  }

  let depth = ancestorId === null ? -1 : depths.get(ancestorId)
  if (depth === null) throw readError("DATA")
  while (path.length) depths.set(path.pop(), ++depth)
  return depths.get(id)
}

/**
 * @param {object} reminder - Due fields from one adapter row.
 * @param {?string} reminder.dueAt - UTC timestamp, or null for an undated reminder.
 * @param {boolean} reminder.allDay - Use the calendar date alone and rank at local midnight.
 * @param {?string} reminder.timeZone - A null zone marks a floating clock time for a timed reminder.
 * @returns {{rank: number, dueDate: ?string, dueTime: ?string}} Epoch milliseconds (Infinity if undated), display date (YYYY-MM-DD) and time (HH:mm). Absent fields are null.
 */
function effectiveDue({ dueAt, allDay, timeZone }) {
  if (dueAt === null) return { rank: Infinity, dueDate: null, dueTime: null }
  if (allDay || timeZone === null) {
    // A UTC suffix carries floating calendar fields on the wire. Rank them in the host zone.
    const dueDate = dueAt.slice(0, 10)
    const local = allDay ? `${dueDate}T00:00:00` : dueAt.slice(0, -1)
    return { rank: Date.parse(local), dueDate, dueTime: allDay ? null : dueAt.slice(11, 16) }
  }

  const instant = new Date(dueAt)
  /** Return the numeric month, day, hour or minute as a zero-padded string. */
  const pad = value => String(value).padStart(2, "0")
  const year = String(instant.getFullYear()).padStart(4, "0")
  return {
    rank: instant.getTime(),
    dueDate: `${year}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`,
    dueTime: `${pad(instant.getHours())}:${pad(instant.getMinutes())}`,
  }
}

/**
 * Prepare one list’s eligible reminders for selection across lists.
 * @param {Map} byId - All rows for this list keyed by reminder ID, including hidden ancestors.
 * @param {string[]} reminderIds - Full reminder IDs in Apple’s manual order.
 * @param {boolean} showCompleted - Include completed rows when true.
 * @param {number} listIndex - Zero-based position of this list in the configured selection.
 * @param {"manual"|"title"|"date"} sortOrder - Manual mode requires a position for every eligible row.
 * @returns {Array} Candidates carrying the row, original depth, due fields, list index and manual rank.
 */
function rankList(byId, reminderIds, showCompleted, listIndex, sortOrder) {
  const depths = new Map()
  const eligible = new Map()
  for (const row of byId.values()) {
    if (row.deleted || (!showCompleted && row.completed)) continue
    const depth = originalDepth(row.id, byId, depths)
    // Manual order requires a position for every eligible row. Missing positions come last on title or date ties within this list.
    if (depth <= 2) eligible.set(row.id, { row, due: effectiveDue(row), depth, listIndex, manualRank: reminderIds.length })
  }

  const ranked = []
  for (const [manualRank, id] of reminderIds.entries()) {
    const candidate = eligible.get(id)
    if (!candidate) continue
    candidate.manualRank = manualRank
    ranked.push(candidate)
    eligible.delete(id)
  }
  if (sortOrder === "manual" && eligible.size > 0) throw readError("DATA")
  return [...ranked, ...eligible.values()]
}

/**
 * @param {object} left - First candidate with row, due rank, list index and manual rank.
 * @param {object} right - Second candidate with the same fields.
 * @param {"title"|"date"} sortOrder - Primary comparison before list, manual-position and ID ties.
 * @returns {number} Negative if left ranks first, positive if right ranks first, zero if tied.
 */
function compareRank(left, right, sortOrder) {
  if (sortOrder === "date" && left.due.rank !== right.due.rank) return left.due.rank - right.due.rank
  const primary = sortOrder === "title" ? titleCollator.compare(left.row.title, right.row.title) : 0
  const order = primary || left.listIndex - right.listIndex
    || left.manualRank - right.manualRank
  if (order !== 0 || left.row.id === right.row.id) return order
  return left.row.id < right.row.id ? -1 : 1
}

/**
 * @param {Array} selected - Ranked candidates that survived the shared row limit for this list.
 * @param {Map} byId - All fetched rows keyed by ID, including omitted parents.
 * @returns {Array} Display rows in parent-first order, each retaining its original depth.
 */
function hierarchyRows(selected, byId) {
  /** Return the full ID of the candidate’s row for ancestor lookup. */
  const selectedIds = new Set(selected.map(({ row }) => row.id))
  const children = new Map()
  for (const candidate of selected) {
    let parentId = candidate.row.parentId
    while (parentId !== null && !selectedIds.has(parentId)) parentId = byId.get(parentId).parentId
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId).push(candidate)
  }

  const ordered = []
  /** Append the selected descendants of parentId to ordered in display order. A null parentId starts at the visible roots. */
  function appendChildren(parentId) {
    for (const { row, depth, due } of children.get(parentId) ?? []) {
      ordered.push({
        title: row.title, notes: row.notes, url: row.url, completed: row.completed, depth, dueDate: due.dueDate, dueTime: due.dueTime,
      })
      appendChildren(row.id)
    }
  }
  appendChildren(null)
  return ordered
}

/**
 * Select rows across lists, then lay them out by list and ancestry.
 * @param {object} data - Resolved lists with their original selector indices and a fetched batch per list at the same resolved position.
 * @param {boolean} showCompleted - Include completed reminders when true.
 * @param {number} maxReminders - Maximum number of rows across all lists. Zero gives an empty result.
 * @param {"manual"|"title"|"date"} [sortOrder="manual"] - Ranking used to choose rows before grouping.
 * @returns {Array<{listTitle: string, selectorIndex: number, rows: Array}>} Nonempty groups with original selector indices and parent-first display rows.
 */
function selectGroups({ lists, batches }, showCompleted, maxReminders, sortOrder = "manual") {
  /** Return a map from full ID to reminder row for this batch, including hidden ancestors. */
  const records = batches.map(({ reminders }) => new Map(
    /** Return [row.id, row] as a map entry. */
    reminders.map(row => [row.id, row]),
  ))
  /** Return eligible candidates using this batch’s reminderIds and its index in the resolved list array. */
  const ranked = batches.flatMap(({ reminderIds }, index) =>
    rankList(records[index], reminderIds, showCompleted, index, sortOrder),
  )
  /** Return the sort comparison for left and right under this instance’s ranking mode. */
  if (sortOrder !== "manual") ranked.sort((left, right) => compareRank(left, right, sortOrder))
  /** Return a fresh array to hold this list’s selected candidates. */
  const selectedByList = lists.map(() => [])
  for (const candidate of ranked.slice(0, maxReminders)) selectedByList[candidate.listIndex].push(candidate)

  const groups = []
  for (const [index, selected] of selectedByList.entries()) {
    if (!selected.length) continue
    const { title: listTitle, selectorIndex } = lists[index]
    groups.push({ listTitle, selectorIndex, rows: hierarchyRows(selected, records[index]) })
  }
  return groups
}

module.exports = { selectGroups }
