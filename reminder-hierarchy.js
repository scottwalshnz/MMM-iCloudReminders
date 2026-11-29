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

function hierarchyRows({ reminders, reminderIds }, showCompleted) {
  const byId = new Map(reminders.map(row => [row.id, row]))
  const depths = new Map()
  const selected = new Map()
  for (const row of byId.values()) {
    if (row.deleted || (!showCompleted && row.completed)) continue
    if (originalDepth(row.id, byId, depths) <= 2) selected.set(row.id, row)
  }

  // Insertion order keeps the first occurrence of each eligible ID.
  const rankedIds = new Set(reminderIds.filter(id => selected.has(id)))
  if (rankedIds.size !== selected.size) throw readError("DATA")

  const children = new Map()
  for (const id of rankedIds) {
    const row = selected.get(id)
    let parentId = row.parentId
    while (parentId !== null && !selected.has(parentId)) parentId = byId.get(parentId).parentId
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId).push(row)
  }

  const ordered = []
  function appendChildren(parentId) {
    for (const row of children.get(parentId) ?? []) {
      ordered.push({ title: row.title, completed: row.completed, depth: depths.get(row.id) })
      appendChildren(row.id)
    }
  }
  appendChildren(null)
  return ordered
}

module.exports = { hierarchyRows }
