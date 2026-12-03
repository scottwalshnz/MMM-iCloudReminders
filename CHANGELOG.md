# Changelog

## 0.1.0 — 2026-12-03

Initial release for MagicMirror². [Setup guide](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/docs/pyicloud-setup.md) · [Configuration options](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#configuration-options) · [Screenshots](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#screenshots)

- View reminders from one or more iCloud lists without editing them on the mirror. Select lists by exact title or full ID. Completed reminders are hidden by default.
- Group reminders by list, with optional headings and per-list colours. Subtasks are indented beneath their parents when both are shown.
- Use Apple Reminders order, or sort by title or earliest due date and time. One display limit applies across the selected lists.
- Choose independently whether to show available notes, URLs, due dates and due times.
- If a refresh fails after a successful read, the mirror keeps the last complete result and marks it stale. The next success clears the error and stale label. An empty success clears the old rows.
