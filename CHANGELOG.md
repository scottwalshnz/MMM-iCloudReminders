# Changelog

## 0.1.3 — 2026-12-17

- Align list headings, reminder titles, notes, URLs and status messages to the start of the text direction across MagicMirror² regions. The centre panel stays centred on screen, with left-aligned reminders in English. Subtasks retain their indentation and the date column stays at the right edge in English.
- Document the alignment default and show how to restore inherited region alignment in MagicMirror² custom CSS.
- Update the development lint dependency `@stylistic/eslint-plugin` from 6.0.1 to 6.1.0 and lock the new version.

## 0.1.2 — 2026-12-04

- Rename the README configuration heading so the MagicMirror² module directory can find both existing examples. The examples show a minimal setup and how to select a list by full ID when two lists share a title.
- Add a draft 2020-12 configuration schema for all 16 module options. Editors can show required inputs, defaults, choices and numeric limits. The module still resolves iCloud lists and checks CSS values at runtime.
- Declare the Node.js package format as CommonJS for the helper and its support files. ESLint continues to load its ES module configuration.
- Update the development dependency `globals` to 17.15.0 and lock that version. A clean install from the lockfile passes lint with the other five direct lint dependencies at their existing versions.
- Document the requirements for discoverable examples, editor support, the package format and reproducible linting.

## 0.1.1 — 2026-12-04

- Fix manual sorting when some or all manual positions are missing. Within each configured list, rank eligible reminders with a position first, then append the rest in the order PyiCloud returns them. If no positions are supplied, use that order for the whole list. The shared display limit applies across lists in configuration order.
- Document manual sorting and the fallback in the configuration guide, requirements and design notes.
- Upgrade development linting to ESLint 10 and update its JavaScript, CSS, Markdown and Stylistic packages and lockfile. Adjust the lint rules to preserve the existing JavaScript style and remove obsolete CSS suppressions. The lint toolchain requires Node.js 20.19 or later in the 20.x line, 22.13 or later in the 22.x line, or 24 and later.

## 0.1.0 — 2026-12-03

Initial release for MagicMirror². [Setup guide](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/docs/pyicloud-setup.md) · [Configuration options](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#configuration-options) · [Screenshots](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#screenshots)

- View reminders from one or more iCloud lists without editing them on the mirror. Select lists by exact title or full ID. Completed reminders are hidden by default.
- Group reminders by list, with optional headings and per-list colours. Subtasks are indented beneath their parents when both are shown.
- Use Apple Reminders order, or sort by title or earliest due date and time. One display limit applies across the selected lists.
- Choose independently whether to show available notes, URLs, due dates and due times.
- If a refresh fails after a successful read, the mirror keeps the last complete result and marks it stale. The next success clears the error and stale label. An empty success clears the old rows.
