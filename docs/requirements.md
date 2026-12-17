# MMM-iCloudReminders requirements

## Accounts and lists

### FR-001 — Read-only display

The module provides a read-only view of iCloud lists. People add, edit and complete reminders in Apple Reminders with iCloud sync enabled. Those changes appear on the mirror after a successful refresh.

### FR-002 — Independent instances

The module supports multiple instances in one MagicMirror² configuration. Each instance names one iCloud account by its host alias and selects one or more lists. The host holds the saved credentials for that alias. Every other module option has a default. Instances can use the same or different accounts. Each uses its own settings and displays results from its own selection.

### FR-003 — List selection

The module accepts one selector string or a non-empty array of strings. An array may contain titles, IDs or both. A string starting with `List/` selects by its full ID. Every other string selects by title. Each title lookup uses the first match in the returned order, including when several lists share that title.

### FR-004 — Fetch timing

The module waits for the configured initial delay after an instance loads, then fetches its selected lists. The delay defaults to 10,000 ms (10 seconds). Subsequent fetches run at a separately configurable interval, defaulting to 900,000 ms (15 minutes).

## Which reminders appear

### FR-005 — Completed reminders

The module shows only incomplete reminders when the completed-reminders option is `false` (the default). Setting it to `true` includes completed reminders in the same selection. CSS styling distinguishes completed from incomplete reminders even when only titles are visible.

### FR-006 — Reminder hierarchy

The module displays top-level reminders, children and grandchildren. It stops after these three levels. Each child appears one indentation step deeper than its parent, using the default step in [NFR-002](#nfr-002--css-customisation). When both are selected, the child appears beneath its parent. If the parent misses the cut, the selected child keeps its original indentation. Displayed siblings follow the selected sort order.

### FR-007 — Sort order

The module accepts three sort options. In `manual` (the default), the module ranks eligible reminders one list at a time in configured list order. Within each list, it ranks eligible reminders by their IDs’ first positions in the list’s manual order array, then appends any remaining eligible reminders in the order PyiCloud returns them. If the manual order array is empty, all eligible reminders in that list follow PyiCloud return order. The other modes rank reminders across all selected lists. `title` sorts alphabetically. `date` sorts by due date and time, earliest first, with undated reminders last. Date sorting uses these values even when they are hidden.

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

### FR-015 — Per-list colour

The optional `listColors` setting is a plain object and defaults to `{}`. Each own key matches the exact string of a configured selector, whether `lists` is a string or an array. Each value is a nonempty string the browser accepts as a CSS colour. For example, `lists: ["Errands", "List/B"]` with `listColors: {Errands: "#75beff", "List/B": "coral"}` assigns a colour to each selection. An invalid map, key or value shows a local `CONFIG` error before polling.

The first selector resolving to a distinct list controls its colour, even when that selector has no colour entry. A later alias of that list has no effect. Two distinct lists with the same title can use different colours. A visible group uses its own colour when another selected group has no visible rows. Each instance can colour the same list differently.

A list’s colour applies at every depth to its heading and all visible titles, notes, URLs, due dates and due times. [FR-009](#fr-009--list-headings) and [FR-010](#fr-010--reminder-fields) govern visibility. Rows keep their colour when headings are hidden. An uncoloured list uses the [NFR-001](#nfr-001--default-appearance) defaults. Field-specific CSS overrides and completed-title strike-through still apply.

### NFR-001 — Default appearance

On the same mirror theme, titles and due fields increase from 15 to 16.5 CSS px, notes and URLs from 13 to 14.3 CSS px, and list headings from 18 to 21.6 CSS px. Without a configured list colour, headings and titles are white and details are grey (`#999`). Titles use bold Roboto Condensed on a 20 px line. Dates and times use regular weight. A small gap marks the start of each visible list heading.

Loading, empty, error and stale text each use 1.10 times their own inherited baseline size. Apply each size increase once. Wrapped notes and URLs remain readable within the layout in FR-011 and FR-012.

By default, list headings, reminder titles, notes, URLs and loading, empty, error and stale messages align to the inline start in every region. This is the left edge for left-to-right text and the right edge for right-to-left text. Notes and URLs share their title’s indented edge. MagicMirror² controls panel placement. Due dates and times retain their separate column, right-aligned in English.

### NFR-002 — CSS customisation

The module lets the mirror owner style each displayed field independently in CSS, including the list title, reminder title, notes, URL, due date and due time. CSS also controls indentation on the shared text cell. The default step is `2em` per original depth level, giving offsets of 0, 2em and 4em for parents, children and grandchildren. A field-specific font change preserves alignment with the title.

## Refresh behaviour

### FR-013 — Refresh results

The module replaces an instance’s displayed reminders after a successful refresh of all its selected lists. When completed reminders are hidden, completing a visible reminder frees its place for the next eligible reminder, if one is available. An empty selection clears that instance’s reminder rows.

### FR-014 — Refresh failure and recovery

The module shows an error on the affected instance if any selected list fails to load. It retains the last complete selection, if available, and marks it as stale. The next successful refresh clears the error and stale indication and displays the current selection.

## Setup

### NFR-003 — Installation and configuration guidance

The module README (and/or supporting markdown files) explains how to install the module, configure access through PyiCloud and select the lists to display. It identifies required settings and gives the defaults for optional settings. A worked example shows how to find a list’s full ID and use it in the configuration when two lists share a title. The README shows how to configure list colours and distinguishes the `2em` default indentation step from its `4em`-per-level example.

The README’s `Configuration` section contains two examples that the MagicMirror² module directory can find and an operator can paste into the `modules` array. One shows the minimal configuration. The other selects one of two lists with the same title by its full ID. A `config.schema.json` file at the repository root describes every public setting in the module’s `config` object for configuration editors. It identifies required settings, types, choices, numeric bounds and optional defaults as specified in FR-002–005, FR-007–012, FR-015 and [design Appendix A](design.md#appendix-a--configuration-changes).

### NFR-004 — Node package format and lint compatibility

The package declares its Node.js module format explicitly. Node.js can load the CommonJS helper and the ES module lint configuration under that declaration. After a clean installation of the development dependencies from the committed lockfile with `npm ci --include=dev`, `node --run lint` passes.
