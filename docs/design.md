# MMM-iCloudReminders design

## Module responsibilities

Each browser instance requests the lists it displays. The shared helper answers with a complete selection or an error. People add or complete reminders in Apple Reminders. Their changes reach the mirror on the next successful refresh. [Architecture](architecture.md) · [System context](system-context.md) · [FR-001](requirements.md#fr-001--read-only-display)

| File | Responsibility |
| --- | --- |
| [MMM-iCloudReminders.js](../MMM-iCloudReminders.js) | Validate instance settings, request a refresh and render the matching reply. |
| [node_helper.js](../node_helper.js) and [adapter-exchange.js](../adapter-exchange.js) | Queue reads, select the iCloud route and return the display rows or a public error. |
| [icloud_reminders.py](../icloud_reminders.py) and [requirements.txt](../requirements.txt) | Use the pinned PyiCloud client to discover lists and fetch their reminders. |
| [MMM-iCloudReminders.css](../MMM-iCloudReminders.css) | Style reminder fields within the module. |

## Account setup

The mirror service runs `python3` from a Python 3.11 or later environment containing `pyicloud[cli]==2026.11.2`. `ICLOUD_REMINDERS_ACCOUNTS_FILE` points to a JSON file outside the web root. Each account has a public alias and its own persistent session directory. Only the mirror service user needs access to the file and directories. [PyiCloud release](https://pypi.org/project/pyicloud/2026.11.2/) · [FR-002](requirements.md#fr-002--independent-instances) · [AD-INT-002](architectural-decisions.md#ad-int-002--call-python-from-the-node-helper)

```json
{
  "home": {"appleId": "owner@example.com", "cookieDirectory": "/var/lib/mirror/reminders/home"}
}
```

The CLI and adapter take turns owning a session directory. For first sign-in, renewal and list discovery, stop polling and wait for the active adapter before using the CLI as the service user. Resume polling after the CLI exits. If two aliases point to the same resolved directory, a request for either reports `CONFIG` before Python opens it. [PyiCloud setup](pyicloud-setup.md) · [Session ownership](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/guides/compatibility.md#saved-state-permissions-and-ownership)

Suppose the list output shows two entries titled `Home`, one with `scope: "private"` and `id: "List/A"`, the other with `scope: "shared"` and `id: "List/B"`. Set `config: { account: "home", lists: "List/B" }` to display the shared list. Use the full ID from the actual output. [NFR-003](requirements.md#nfr-003--installation-and-configuration-guidance) · [AD-DEP-001](architectural-decisions.md#ad-dep-001--pin-pyicloud-to-2026112) · [PyiCloud CLI guide](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/guides/cli.md)

## Instance lifecycle and socket messages

`start()` validates the [options](#appendix-a--configuration-changes). Invalid settings produce a local `CONFIG` error. A valid instance uses `this.identifier` as its `instanceId`, waits `initialDelayMs` before its first tick, then ticks every `refreshIntervalMs`, including while hidden. A tick sends a request only when none is pending. `getDom()` reads the instance’s last complete result and current error. [FR-004](requirements.md#fr-004--fetch-timing) · [MagicMirror² module guide](https://docs.magicmirror.builders/module-development/core-module-file.html)

Every socket message carries `instanceId` and `requestId` as strings. The request ID is fresh across reloads and browser clients. The helper validates selection options and broadcasts replies. A browser accepts a reply only while both IDs match its pending request. A terminal result, error or browser timeout clears the pending ID and watchdog before `updateDom()`. A late reply then has no effect. [AD-RUN-001](architectural-decisions.md#ad-run-001--route-each-refresh-by-instance-id) · [MagicMirror² helper guide](https://docs.magicmirror.builders/module-development/node-helper.html)

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Ready
    Ready --> Pending: tick sends request
    Pending --> Pending: QUEUED extends wait once
    Pending --> Ready: RESULT, ERROR or timeout
```

| Notification | Direction | Fields besides `instanceId` and `requestId` |
| --- | --- | --- |
| `ICLOUD_REMINDERS_REFRESH` | Browser → helper | `account`, `lists` (normalised to an array), `showCompleted`, `sortOrder`, `maxReminders`. |
| `ICLOUD_REMINDERS_QUEUED` | Helper → browsers | `waitMs`, a positive integer. Sent immediately when this job has to wait for the account. It changes only the watchdog. |
| `ICLOUD_REMINDERS_RESULT` | Helper → browsers | `listCount` (number of distinct lists selected), `groups` (ordered array of `{listTitle, selectorIndex, rows}`, one per resolved list with rows). Two groups may share a title. |
| `ICLOUD_REMINDERS_ERROR` | Helper → browsers | `code`, `message`. The helper assigns a short display message for `CONFIG`, `AUTH`, `LIST`, `FETCH`, `DATA` or `TIMEOUT`. |

`selectorIndex` is the first matching selector’s zero-based position in the browser’s original selector array. It is unchanged by duplicate routes or groups omitted after the limit. `rows` is in final display order. Each row contains `title` (string), `notes` and `url` (string or `null`), `dueDate` (`YYYY-MM-DD` or `null`), `dueTime` (`HH:mm` or `null`), `depth` (0, 1 or 2) and `completed` (boolean). For example, one selected child can be the entire reply payload.

```json
{
  "instanceId": "module_3_MMM-iCloudReminders", "requestId": "r17", "listCount": 2,
  "groups": [{"listTitle": "Garden", "selectorIndex": 1, "rows": [
    {"title": "Water seedlings", "notes": null, "url": null, "dueDate": "2026-12-02",
     "dueTime": null, "depth": 1, "completed": false}
  ]}]
}
```

The helper runs jobs in arrival order per account alias. A repeated `(instanceId, requestId)` already queued or running uses the existing job. A started job keeps its pair registered through child close, even if the helper sends an earlier error. Each job gets 90 seconds **from the time it starts**. At expiry the helper emits `TIMEOUT` once, asks the child to terminate and forces termination if it is still running five seconds later. The next job starts after the child’s `close` event. On shutdown the helper stops accepting work, discards waiting jobs and waits for the active children to close. A child newly asked to terminate gets one second before forced termination, within MagicMirror²’s three-second shutdown window. Different accounts can run concurrently.

The browser initially allows 100 seconds for a reply. If there are `n` jobs ahead of this request, including the running job, the helper sends `QUEUED` with `waitMs = (n + 1) * 95000 + 5000`. This allows 90 seconds of execution and five seconds of cleanup per job, plus five seconds for delivery. The browser rearms its watchdog only on the first matching `QUEUED`. For example, two same-account reads taking 60 seconds each can both succeed at about 60 and 120 seconds. The second browser allows 195 seconds. Loss of a request or reply still leads to a timeout and a retry on the next scheduled tick.

| Event | Visible state on the matching instance |
| --- | --- |
| Before the first result | A loading message appears. Invalid configuration shows its error. |
| Successful refresh | Replace the entire result and clear the error and stale indication. `groups: []` clears all rows and headings. |
| Failure before any success | Show the error alone. |
| Failure after a success | Keep the previous complete result, show the error and mark that result stale, even if it was empty. A retry leaves that state on screen until success. |

Instance A selects `Home` and `Garden` in date order with a limit of one and the default heading setting. It sets `listColors: {Garden: "coral"}` locally. All reminders are incomplete. Only the child “Water seedlings” has a due date. The result above shows the `Garden` heading and that child indented one level, both in coral. If `Home` fails on the next refresh, A keeps the child and shows both error and stale indicators. When both lists next load with no eligible rows, `listCount: 2, groups: []` clears the heading, child and both indicators. Instance B ignores A’s messages and keeps its own display. [FR-006](requirements.md#fr-006--reminder-hierarchy) · [FR-013](requirements.md#fr-013--refresh-results) · [FR-014](requirements.md#fr-014--refresh-failure-and-recovery)

## Helper and Python exchange

The helper spawns `python3` with the module-relative adapter path as an argument. One child handles both operations for one refresh and retains the discovered PyiCloud models between them. Each stdin or stdout message is one UTF-8 JSON object ending in a newline and carries `instanceId`, `requestId` and `op`. Python flushes each reply. The helper reads complete lines across stdout chunks and drains stderr independently, so a split Unicode character or a diagnostic message cannot corrupt the exchange. [AD-INT-001](architectural-decisions.md#ad-int-001--read-icloud-lists-through-pyicloud) · [AD-INT-002](architectural-decisions.md#ad-int-002--call-python-from-the-node-helper)

```mermaid
sequenceDiagram
    participant B as Browser instance
    participant H as Shared helper
    participant P as Python adapter
    B->>H: ICLOUD_REMINDERS_REFRESH
    opt Earlier job for this account
        H-->>B: ICLOUD_REMINDERS_QUEUED
    end
    H->>P: discover(account)
    break Discovery fails
        P-->>H: error code
        H->>P: Close stdin
        P-->>H: child close
        H-->>B: ICLOUD_REMINDERS_ERROR
    end
    P-->>H: lists in discovery order
    H->>H: Resolve selectors and deduplicate routes
    H->>P: fetch(refs), then close stdin
    alt All selected lists load
        P-->>H: batches for all refs, then child close
        H-->>B: ICLOUD_REMINDERS_RESULT
    else The child reports a fetch failure
        P-->>H: error code, then child close
        H-->>B: ICLOUD_REMINDERS_ERROR
    end
```

| `op` | Request fields | Successful reply fields |
| --- | --- | --- |
| `discover` | `account` | `ok: true`, `lists` in discovery order. Each descriptor contains `ref` and `title`. |
| `fetch` | `refs`, the ordered array of resolved list references | `ok: true`, `batches`, exactly one per requested reference. Each batch contains `ref`, `reminderIds` and `reminders`. |

A `ref` contains `id` (full `List/…`), `scope` (`private` or `shared`), `zoneName` (string) and `zoneOwner` (string or `null`). Compare the four values within the account. The same key identifies the discovered model and returned batch within the helper, including when two lists share a title. The result uses the original selector index to identify a group in the browser. Replies echo the three message identifiers. Failure replies contain `ok: false` and a `code`.

If `discover` returns `ok: false`, the helper skips `fetch` and closes the child’s stdin. Once the child closes, the helper sends one `ICLOUD_REMINDERS_ERROR` with the adapter’s error code and the corresponding public message, and releases the account’s queue slot. On successful discovery, the helper closes stdin after sending `fetch` or as soon as it finds a selector it cannot resolve.

The adapter finishes any complete command already read and exits on end of input. Success requires one valid final reply, a one-to-one match between requested references and returned batches, and the child’s `close` event with code zero. Node can still deliver stdout after `exit`. A failed read or unexpected exit discards the partial result. A malformed or extra frame stops the child. The helper sends just one terminal notification even if an error, timeout and `close` arrive in succession. [Node child-process events](https://nodejs.org/api/child_process.html#event-close)

For `discover`, Python resolves the alias, opens `PyiCloudService(apple_id=appleId, cookie_directory=cookieDirectory, authenticate=False)` and calls `get_auth_status()`. An explicit sign-in challenge or credential rejection yields `AUTH`. An inconclusive `authenticated: false` yields `FETCH` with the message “Check the iCloud connection and saved session.” The pinned probe can return that status after a connection failure. The next scheduled tick retries. [PyiCloud session check](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/base.py#L530-L561) · [PyiCloud connection errors](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/exceptions.py#L60-L70)

With an authenticated session requiring neither two-step nor two-factor verification, Python binds `service = api.reminders` once. The property checks web-access consent on each access. Python consumes `service.lists()` in full, skips deleted lists and folders (`is_group`), and retains each list model by `ref`. PyiCloud can skip an unavailable shared zone, so selection uses the returned lists in discovery order. [FR-003](requirements.md#fr-003--list-selection) · [AD-DATA-001](architectural-decisions.md#ad-data-001--resolve-selectors-to-a-specific-icloud-list) · [PyiCloud service accessor](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/base.py#L1747-L1764)

```mermaid
flowchart LR
    S{"Starts with List/?"} -->|Yes| I["Match full ID<br/>across routes"]
    S -->|No| T["Find first exact title"]
    I -->|One route| K["Keep first use of full route<br/>and its original selector index"]
    T -->|Match| K
    I -->|Zero or ambiguous| E["LIST error"]
    T -->|No match| E
```

For `fetch`, Python calls `service.list_reminders(model, include_completed=True)` for each resolved model. Including completed records preserves ancestors when completed rows are hidden. PyiCloud follows continuation pages. Its `results_limit` controls page size. The helper applies the display limit after all reads. [Scoped list read](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/services/reminders/service.py#L542-L579) · [Pagination](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/services/reminders/_reads.py#L438-L475)

Each batch carries the list’s `reminder_ids` in `reminderIds`. Normalise these IDs, reminder IDs and parent links to `Reminder/…` within that batch. Each reminder has the following wire fields. [Pinned models](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/services/reminders/models/domain.py) · [Record mapping](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/services/reminders/_mappers.py)

| Fields | Source and representation |
| --- | --- |
| `id`, `parentId` | The reminder’s `id` and `parent_reminder_id`. A root has `parentId: null`. |
| `title`, `notes` | `title` is a string. `desc` supplies notes, or `null` when empty. |
| `url` | Match non-empty URL attachments by their own `reminder_id`. Prefer the first match listed in `attachment_ids`, qualifying raw IDs with `Attachment/`. If none is listed, use the matching URL attachment with the lowest full ID. With no match, send `null`. [Upstream scoped attachment example](https://github.com/timlaing/pyicloud/blob/2026.11.2/tests/services/test_reminders_cloudkit.py#L3107-L3165) |
| `completed`, `deleted` | Boolean values from the reminder model. |
| `dueAt`, `allDay`, `timeZone` | ISO UTC timestamp from `due_date`, boolean `all_day`, and `time_zone`. An absent date or zone is `null`. |

The helper maps failures to fixed public messages. `CONFIG` covers invalid settings or bindings, `LIST` covers unmatched or ambiguous selectors, `DATA` covers invalid frames or inconsistent records, and `FETCH` covers service or process failures. `AUTH` calls for sign-in on the host. `TIMEOUT` means the execution deadline or browser watchdog expired. The adapter writes a generic diagnostic to stderr for malformed messages. The helper drains stderr and sends public socket errors with the instance ID, request ID, code and fixed message. Reminder text, session contents and raw exceptions stay out of public errors.

## From list records to display rows

1. **Establish depth.** For each list, index all fetched records by ID before filtering. Follow parent links from each candidate, including links through hidden ancestors. Roots have depth 0. A missing parent or cycle that prevents establishing an eligible row’s depth yields `DATA`. Exclude deleted rows, depths above 2 and, when `showCompleted` is false, completed rows. [FR-005](requirements.md#fr-005--completed-reminders) · [FR-006](requirements.md#fr-006--reminder-hierarchy)
2. **Rank candidates.** `manual` visits lists in configured order and eligible IDs in each list’s `reminderIds` order. Use the first occurrence of each ID and skip entries with no eligible row. Append any eligible rows absent from `reminderIds` in fetch order before continuing to the next list. An empty array leaves all eligible rows in fetch order. `title` compares all candidates alphabetically with the helper’s `Intl.Collator()` using the host locale. `date` orders dated candidates by their effective due instant and puts undated ones last. Break title/date ties by configured list position, first position in `reminderIds` (missing last), then canonical reminder ID. [FR-007](requirements.md#fr-007--sort-order) · [AD-DATA-002](architectural-decisions.md#ad-data-002--use-the-lists-id-sequence-for-manual-order)
3. **Apply one limit.** Take at most `maxReminders` from this ranked sequence across all selected lists. Parents, children and grandchildren each consume one place. When a reminder drops out on a later refresh, the next eligible one can enter. [FR-008](requirements.md#fr-008--display-limit) · [AD-DATA-003](architectural-decisions.md#ad-data-003--apply-one-limit-before-grouping-rows)
4. **Lay out that selection.** Group by list in configured order. Within each group attach each selected row to its nearest selected ancestor, or make it a group root if it has none. Emit parents before their children, visiting roots and siblings in rank order. Carry original `depth` even when the parent misses the cut. Emit only groups with selected rows and include each group’s original `selectorIndex`. [FR-006](requirements.md#fr-006--reminder-hierarchy) · [FR-009](requirements.md#fr-009--list-headings)

On the tested Mac, indenting a reminder that already had a subtask made the two reminders siblings under their new parent. The live check verified one level of subtasks. A controlled four-level fixture verified that hiding the root preserved the child’s and grandchild’s original depths and that the mirror omitted the fourth level.

The helper maps `dueAt`, `allDay` and `timeZone` before sorting. Floating values take their calendar and clock fields from the encoded UTC components and use the mirror host’s zone for ranking. Timed midnight yields `dueTime` of `00:00`. All display clients use the host’s resulting `dueDate` and `dueTime` strings, including a browser in another time zone. Hiding a field affects only rendering. [FR-010](requirements.md#fr-010--reminder-fields) · [PyiCloud date semantics](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/services/reminders.md?plain=1#L261-L269)

```mermaid
flowchart LR
    V{"Due value"} -->|Absent| N["Sort last<br/>Both fields null"]
    V -->|All day| A["Floating day<br/>at mirror midnight"]
    V -->|Timed, no zone| F["Floating date and time<br/>on mirror clock"]
    V -->|Timed, with zone| Z["Convert instant<br/>to mirror zone"]
    A -->|Date only| R["Rank by instant<br/>and format fields"]
    F -->|Date and time| R
    Z -->|Date and time| R
```

In the nested manual-order check, two incomplete sibling subtasks swapped fifth and sixth places in Apple Reminders, the list’s `reminder_ids` and the mirror. The raw fetched rows kept their previous order. A completed subtask under another parent remained second in the app, the ID sequence and the mirror. The check covered one sibling move and a stationary completed row. Ordering after a move of a completed row or a deeper descendant remains unverified. [AD-DATA-002](architectural-decisions.md#ad-data-002--use-the-lists-id-sequence-for-manual-order)

On the tested Mac, Apple Reminders showed 2 December 2026 with no time. PyiCloud 2026.11.2 returned midnight UTC on 2 December, `all_day: true` and a null zone. The Auckland helper returned `2026-12-02` and a null time. A timed reminder shown at midnight on 1 December used the default Auckland zone. Its model held `2026-11-30T11:00:00Z`, `all_day: false` and `Pacific/Auckland`. The helper returned `2026-12-01` and `00:00`.

Saving the same midnight through Apple EventKit with no time zone produced `2026-12-01T00:00:00Z`, `all_day: false` and a null zone in PyiCloud. A fresh EventKit read retained 1 December at 00:00 with no zone. The Auckland helper preserved that date and time. The device comparison covers these December dates at UTC+13. Daylight-saving transitions were outside the check.

## Mirror display

`getDom()` creates elements and assigns reminder, list and status strings with `textContent`. Always render the title. Render each optional field only when its own setting is enabled and it has a value. With `showNotes` enabled, a note adds a `.reminder-notes` line beneath the title with the same indentation. A URL displays as read-only text. A non-empty group gets a heading when `showListTitles` is `true`, or when it is `"auto"` and `listCount` is at least two. The count includes configured distinct lists that contribute no selected row. [FR-009](requirements.md#fr-009--list-headings) · [FR-010](requirements.md#fr-010--reminder-fields)

The browser validates `listColors` before polling and keeps it local. It looks up the exact configured selector at each group’s `selectorIndex`, using a one-element array when `lists` is a string. An own colour entry becomes `--reminder-list-color` on the group. Each visible field can use that inherited property or its own white or grey default. Field-specific CSS can override the colour. [FR-015](requirements.md#fr-015--per-list-colour)

Due fields share a right-hand cell on the title line. `.due-date` and `.due-time` render the host-formatted strings independently. The cell is omitted when neither field is visible.

```mermaid
flowchart LR
    G["Instance grid"] --> H[".list-title<br/>spans both columns"]
    G --> R["Reminder row<br/>.is-completed when set"]
    R --> T["Column 1 · .reminder-text<br/>.reminder-title<br/>.reminder-notes<br/>.reminder-url"]
    R --> D["Column 2<br/>.due-date and .due-time"]
```

Scope styles under `.MMM-iCloudReminders`. Set the grid to the configured `width`, `max-width: 100%` and `grid-template-columns: minmax(0, 1fr) max-content`. Group and row wrappers use `display: contents`. Place each row’s `.reminder-text` cell in column 1, including on undated rows. Set `min-width: 0` and indent by `depth` times `--reminder-indent` (default `2em`). Apply the indent to the shared cell at the row’s 16.5 px base size so differently sized fields align. List headings, reminder text and status messages align to the inline start regardless of region, giving the hierarchy a consistent starting edge. MagicMirror² positions the panel. The due cell aligns to the inline end of column 2, on the right in English. Each due cell carries its own leading space, so the second column collapses when no due cells are present. The title uses `overflow: hidden`, `white-space: nowrap` and `text-overflow: ellipsis`. Notes and URLs use their own lines and the same ellipsis rule by default. The browser adds `.is-wrapped` to a visible note or URL when its own `wrapNotes` or `wrapUrl` setting is true. That field uses `white-space: normal` and `overflow-wrap: anywhere` within the same indented text column. [FR-011](requirements.md#fr-011--display-width-and-title-truncation) · [FR-012](requirements.md#fr-012--notes-and-url-wrapping) · [AD-UI-001](architectural-decisions.md#ad-ui-001--give-the-date-and-time-a-content-sized-column)

On the black mirror background the title is bold 16.5 px Roboto Condensed on a 20 px line. Dates and times use regular 16.5 px text. Notes and URLs use regular 14.3 px text. List headings use bold 21.6 px text with a 4 px gap above each heading. Headings and titles default to white and other fields to `#999`. The grid scales inherited loading, empty, error and stale text to 110%. `.is-completed .reminder-title` has a line through it. An error and a visible stale label accompany retained rows. [NFR-001](requirements.md#nfr-001--default-appearance) · [NFR-002](requirements.md#nfr-002--css-customisation) · [FR-005](requirements.md#fr-005--completed-reminders)

## Appendix A — Configuration changes

Every key in this table belongs in the module’s `config` object. MagicMirror² owns the outer `module` and `position` keys. [Accounts and lists](requirements.md#accounts-and-lists) · [Which reminders appear](requirements.md#which-reminders-appear) · [Layout and appearance](requirements.md#layout-and-appearance)

| New option | Purpose and accepted values | Default |
| --- | --- | --- |
| `account` | Non-empty string naming a host account alias. | Required, no default |
| `lists` | A non-empty title or full `List/…` ID, or a non-empty array mixing titles and IDs. | Required, no default |
| `listColors` | Plain object mapping exact configured selector strings to browser-supported CSS colours. Invalid settings produce local `CONFIG` before polling. | `{}` |
| `initialDelayMs` | Delay before the first fetch, integer milliseconds from 0 to 2,147,483,647. | `10000` |
| `refreshIntervalMs` | Time between refresh ticks, integer milliseconds from 1 to 2,147,483,647. | `900000` |
| `showCompleted` | Include completed reminders, boolean. | `false` |
| `sortOrder` | Selection order, `"manual"`, `"title"` or `"date"`. | `"manual"` |
| `maxReminders` | Limit across all selected lists, non-negative safe integer. With zero, a successful refresh shows “No incomplete reminders.” or “No reminders.” according to `showCompleted`. | `10` |
| `showListTitles` | List headings, `true`, `false` or `"auto"`. Auto shows headings when two or more distinct lists are selected and hides them for one. | `"auto"` |
| `showNotes` | Display available notes, boolean. | `true` |
| `showUrl` | Display an available URL, boolean. | `true` |
| `showDueDate` | Display an available due date, boolean. | `true` |
| `showDueTime` | Display an available due time, boolean. | `false` |
| `width` | Display width, a string accepted by CSS `width`. | `"400px"` |
| `wrapNotes` | Wrap visible notes across lines, boolean. | `false` |
| `wrapUrl` | Wrap a visible URL, including an unbroken URL, boolean. | `false` |
