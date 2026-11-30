// SPDX-License-Identifier: GPL-3.0-or-later

const { readError } = require("./adapter-exchange")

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

function rankList(byId, reminderIds, showCompleted, listIndex) {
  const depths = new Map()
  const eligible = new Set()
  for (const row of byId.values()) {
    if (row.deleted || (!showCompleted && row.completed)) continue
    if (originalDepth(row.id, byId, depths) <= 2) eligible.add(row.id)
  }

  // Insertion order keeps the first occurrence of each eligible ID.
  const rankedIds = new Set(reminderIds.filter(id => eligible.has(id)))
  if (rankedIds.size !== eligible.size) throw readError("DATA")

  return Array.from(rankedIds, id => ({ row: byId.get(id), depth: depths.get(id), listIndex }))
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
    for (const { row, depth } of children.get(parentId) ?? []) {
      ordered.push({ title: row.title, completed: row.completed, depth })
      appendChildren(row.id)
    }
  }
  appendChildren(null)
  return ordered
}

function selectGroups({ lists, batches }, showCompleted, maxReminders) {
  const records = batches.map(({ reminders }) => new Map(reminders.map(row => [row.id, row])))
  const ranked = batches.flatMap(({ reminderIds }, index) => rankList(records[index], reminderIds, showCompleted, index))
  const selectedByList = lists.map(() => [])
  for (const candidate of ranked.slice(0, maxReminders)) selectedByList[candidate.listIndex].push(candidate)

  const groups = []
  for (const [index, selected] of selectedByList.entries()) {
    if (selected.length) groups.push({ listTitle: lists[index].title, rows: hierarchyRows(selected, records[index]) })
  }
  return groups
}

module.exports = { selectGroups }
