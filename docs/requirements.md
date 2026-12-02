# MMM-iCloudReminders requirements

## Accounts and lists

### FR-001 — Read-only display

The module provides a read-only view of iCloud lists. People add, edit and complete reminders in Apple Reminders with iCloud sync enabled. Those changes appear on the mirror after a successful refresh.

### FR-002 — Independent instances

The module supports multiple instances in one MagicMirror² configuration. Each instance requires credentials for one iCloud account and a selection of one or more lists. Every other module option has a default. Instances can use the same or different accounts. Each uses its own settings and displays results from its own selection.

### FR-003 — List selection

The module accepts one selector string or a non-empty array of strings. An array may contain titles, IDs or both. A string starting with `List/` selects by its full ID. Every other string selects by title. Each title lookup uses the first match in the returned order, including when several lists share that title.

### FR-004 — Fetch timing

The module waits for the configured initial delay after an instance loads, then fetches its selected lists. The delay defaults to 10,000 ms (10 seconds). Subsequent fetches run at a separately configurable interval, defaulting to 900,000 ms (15 minutes).

## Which reminders appear

### FR-005 — Completed reminders

The module shows only incomplete reminders when the completed-reminders option is `false` (the default). Setting it to `true` includes completed reminders in the same selection. CSS styling distinguishes completed from incomplete reminders even when only titles are visible.

### FR-006 — Reminder hierarchy

The module displays top-level reminders, children and grandchildren. It stops after these three levels. Each child appears one indentation step deeper than its parent. When both are selected, the child appears beneath its parent. If the parent misses the cut, the selected child keeps its original indentation. Displayed siblings follow the selected sort order.

### FR-007 — Sort order

The module accepts three sort options. In `manual` (the default), it takes reminders in their Apple Reminders order from the first configured list before moving to the next. The other modes rank reminders across all selected lists. `title` sorts alphabetically. `date` sorts by due date and time, earliest first, with undated reminders last. Date sorting uses these values even when they are hidden.

### FR-008 — Display limit

The module applies one configurable limit across all lists in an instance, defaulting to **10 reminders in total**. It filters by completion and depth, sorts the eligible reminders, takes the first items up to the limit, then groups them by list. Each displayed reminder counts once. A parent, its child and its grandchild use three places. A list heading uses none.

## Layout and appearance

### FR-009 — List headings

The module presents list groups in the order configured. By default it shows headings when the instance selects two or more distinct lists, including lists with no visible rows. A group displays a heading only if it has a visible reminder. An explicit on or off setting overrides the automatic setting.

### FR-010 — Reminder fields

The module always displays the reminder title. Each field below has an independent visibility setting. An enabled field appears when the reminder contains a value. A date-only reminder shows a date when enabled and leaves the time blank.

| Field | Show by default | Position |
| --- | --- | --- |
| Notes | `true` | Beneath the title, aligned with its start |
| URL | `true` | Beneath the title and any visible notes, aligned with the title |
| Due date | `true` | Right-aligned in the date/time column |
| Due time | `false` | In the same column, alongside the date or on its own |

### FR-011 — Display width and title truncation

The module accepts a CSS width for the whole display, defaulting to `400px` and capped by the available mirror region. The right-hand column takes only the space needed for the visible date and time. Hiding both gives that space to the title. Each title fits on one line, truncating at the width left after its indentation and the date/time column.

### FR-012 — Notes and URL wrapping

The module provides separate wrapping options for notes and URLs, both defaulting to `false`. With wrapping off, the field truncates on one line at the same boundary as its title. With wrapping on, the full field continues beneath the title for as many lines as it needs, including an unbroken URL.

### NFR-001 — Default appearance

The module uses compact rows on the mirror’s black background. Reminder titles use bold white 15 px Roboto Condensed on a 20 px line. Dates and times use regular grey (`#999`) text. Notes and URLs use smaller grey text. A larger white heading and a small gap mark the start of each list when headings are visible.

### NFR-002 — CSS customisation

The module lets the mirror owner style each displayed field independently in CSS, including the list title, reminder title, notes, URL, due date and due time. CSS also controls the indentation of children and grandchildren.

## Refresh behaviour

### FR-013 — Refresh results

The module replaces an instance’s displayed reminders after a successful refresh of all its selected lists. When completed reminders are hidden, completing a visible reminder frees its place for the next eligible reminder, if one is available. An empty selection clears that instance’s reminder rows.

### FR-014 — Refresh failure and recovery

The module shows an error on the affected instance if any selected list fails to load. It retains the last complete selection, if available, and marks it as stale. The next successful refresh clears the error and stale indication and displays the current selection.

## Setup

### NFR-003 — Installation and configuration guidance

The module README (and/or supporting markdown files) explains how to install the module, configure access through PyiCloud and select the lists to display. It identifies required settings and gives the defaults for optional settings. A worked example shows how to find a list’s full ID and use it in the configuration when two lists share a title.
