# Changelog

## Unreleased

- Display incomplete reminders from one or more iCloud lists selected by exact title or full ID. Each instance accepts only the reply to its own request.
- Replace the displayed reminders after all selected lists refresh successfully, clearing the rows when the result is empty.
- Retain the last complete display on a failed refresh, including an empty result, and mark it stale until a successful read.
- Discover and read lists through a saved PyiCloud session. Reads sharing an account run in sequence, with a deadline and shutdown cleanup.
