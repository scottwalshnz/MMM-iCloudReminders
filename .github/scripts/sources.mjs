// SPDX-License-Identifier: GPL-3.0-or-later

const moduleSource = "https://github.com/scottwalshnz/MMM-iCloudReminders"
const baseSource = "https://gitlab.com/khassel/magicmirror"
const releaseVersion = /^\d+(?:\.\d+)+(?:[-+][a-zA-Z0-9.-]+)?$/

/** Log an advisory warning for an unavailable source link, copy or notice. */
function warnSource(message) {
  console.warn("::warning::" + message)
}

/** Return available versioned links for the image and optionally preserve required at-risk files through the publisher. */
export async function sourceDescription(
  { commit, versions, baseRevision, pyicloudNotice, requiredCopies = [] },
  { archive, warn = warnSource } = {},
) {
  const links = []

  /** Append one complete link if it fits the registry description. */
  function add(label, href) {
    if (!href) {
      warn("Source link unavailable for " + label)
      return
    }
    const entry = label + ": " + href
    if ([...links, entry].join("\n").length <= 512) links.push(entry)
    else warn("Source link exceeds the image description limit for " + label)
  }

  const mirror = releaseVersion.test(versions?.magicmirror) ? "v" + versions.magicmirror : ""
  const client = releaseVersion.test(versions?.pyicloud) ? versions.pyicloud : ""
  const exactRecipe = /^[a-f0-9]{40}$/.test(baseRevision)
  const recipe = exactRecipe ? baseRevision : mirror
  if (mirror && !exactRecipe) warn("Upstream build revision unavailable. Using the matching release recipes.")
  add("Build", /^[a-f0-9]{40}$/.test(commit) ? moduleSource + "/tree/" + commit + "/docker" : "")
  add("MagicMirror", mirror && "https://github.com/MagicMirrorOrg/MagicMirror/tree/" + mirror)
  add("Base recipes", recipe && baseSource + "/-/tree/" + recipe + "/build")
  add("PyiCloud", client && "https://pypi.org/project/pyicloud/" + client + "/#files")
  if (releaseVersion.test(versions?.certifi)) {
    add("Certifi", "https://pypi.org/project/certifi/" + versions.certifi + "/#files")
  }
  if (pyicloudNotice === false) warn("PyiCloud wheel licence notice is missing or unreadable")

  for (const source of requiredCopies) {
    let reference
    try {
      reference = await archive?.(source)
    } catch {
      // Retain the upstream link and report unavailable copies as advisory.
    }
    add("Archived source", reference)
  }
  return links.join("\n")
}
