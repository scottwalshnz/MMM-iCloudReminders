// SPDX-License-Identifier: GPL-3.0-or-later

const { readError } = require("./adapter-exchange")

const titleCollator = new Intl.Collator()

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

function effectiveDue({ dueAt, allDay, timeZone }) {
  if (dueAt === null) return { rank: Infinity, dueDate: null, dueTime: null }
  if (allDay || timeZone === null) {
    // A UTC suffix carries floating calendar fields on the wire. Rank them in the host zone.
    const dueDate = dueAt.slice(0, 10)
    const local = allDay ? `${dueDate}T00:00:00` : dueAt.slice(0, -1)
    return { rank: Date.parse(local), dueDate, dueTime: allDay ? null : dueAt.slice(11, 16) }
  }

  const instant = new Date(dueAt)
  const pad = value => String(value).padStart(2, "0")
  const year = String(instant.getFullYear()).padStart(4, "0")
  return {
    rank: instant.getTime(),
    dueDate: `${year}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`,
    dueTime: `${pad(instant.getHours())}:${pad(instant.getMinutes())}`,
  }
}

function rankList(byId, reminderIds, showCompleted, listIndex, sortOrder) {
  const depths = new Map()
  const eligible = new Map()
  for (const row of byId.values()) {
    if (row.deleted || (!showCompleted && row.completed)) continue
    const depth = originalDepth(row.id, byId, depths)
    // A missing manual position sorts after the last valid position in this list.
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

function compareRank(left, right, sortOrder) {
  if (sortOrder === "date" && left.due.rank !== right.due.rank) return left.due.rank - right.due.rank
  const primary = sortOrder === "title" ? titleCollator.compare(left.row.title, right.row.title) : 0
  const order = primary || left.listIndex - right.listIndex
    || left.manualRank - right.manualRank
  if (order !== 0 || left.row.id === right.row.id) return order
  return left.row.id < right.row.id ? -1 : 1
}

function hierarchyRows(selected, byId) {
  const selectedIds = new Set(selected.map(({ row }) => row.id))
  const children = new Map()
  for (const candidate of selected) {
    let parentId = candidate.row.parentId
    while (parentId !== null && !selectedIds.has(parentId)) parentId = byId.get(parentId).parentId
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId).push(candidate)
  }

  const ordered = []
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

function selectGroups({ lists, batches }, showCompleted, maxReminders, sortOrder = "manual") {
  const records = batches.map(({ reminders }) => new Map(reminders.map(row => [row.id, row])))
  const ranked = batches.flatMap(({ reminderIds }, index) =>
    rankList(records[index], reminderIds, showCompleted, index, sortOrder),
  )
  if (sortOrder !== "manual") ranked.sort((left, right) => compareRank(left, right, sortOrder))
  const selectedByList = lists.map(() => [])
  for (const candidate of ranked.slice(0, maxReminders)) selectedByList[candidate.listIndex].push(candidate)

  const groups = []
  for (const [index, selected] of selectedByList.entries()) {
    if (selected.length) groups.push({ listTitle: lists[index].title, rows: hierarchyRows(selected, records[index]) })
  }
  return groups
}

module.exports = { selectGroups }
