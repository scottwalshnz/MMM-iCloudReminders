# MMM-iCloudReminders architectural decisions

## iCloud access

### AD-INT-001 — Read iCloud lists through PyiCloud

- **Context** — People add, edit and complete reminders in Apple Reminders. The mirror displays their synced lists. [FR-001](requirements.md#fr-001--read-only-display)
- **Decision** — The module uses PyiCloud’s Reminders service for read-only access to the configured lists.
- **Rationale** — PyiCloud already handles list discovery and retrieves reminders from private and shared lists. [PyiCloud Reminders guide](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/services/reminders.md)
- **Consequences** — Module maintainers own the integration and setup instructions. Changes to iCloud may require an upstream client update. [System context](system-context.md)

### AD-DEP-001 — Pin PyiCloud in requirements.txt

- **Context** — The installation instructions need a supported client release. [NFR-003](requirements.md#nfr-003--installation-and-configuration-guidance)
- **Decision** — The module and [Docker build](mm-docker-image/design.md#dependency-and-image-contract) use the exact PyiCloud CLI version in [requirements.txt](../requirements.txt).
- **Rationale** — Every installation uses the same code to interpret list IDs, parent links and due dates.
- **Consequences** — The README or supporting Markdown includes a worked example using `icloud reminders lists` to find the full `List/…` ID of the intended list when two lists share a title. The example uses that ID as the list selector in the module configuration. Maintainers recheck shared-list selection and manual reminder ordering before accepting a pin change.

<a name="magicmirror-runtime"></a>

## MagicMirror² runtime

```mermaid
flowchart LR
    A["Browser instance A"] <--> H["Shared Node helper"]
    B["Browser instance B"] <--> H
    H <-->|JSON| P["Local Python adapter"]
    P <-->|PyiCloud| C["iCloud Reminders"]
```

### AD-INT-002 — Call Python from the Node helper

- **Context** — MagicMirror² renders in JavaScript and PyiCloud runs in Python. [Project implementation guidance](../AGENTS.md#implementation)
- **Decision** — `node_helper.js` exchanges JSON requests, results and errors with a local Python adapter over standard input and output.
- **Rationale** — An instance needs only an account reference. Its credentials, session files and PyiCloud objects stay on the mirror host.
- **Consequences** — Python reads iCloud. The helper sends selected rows with their completion flags or a refresh error over the module socket. Browser JavaScript builds the display for the matching instance.

### AD-RUN-001 — Route each refresh by instance ID

- **Context** — Two instances can use the same account with different lists and refresh schedules. [FR-002](requirements.md#fr-002--independent-instances) · [FR-004](requirements.md#fr-004--fetch-timing)
- **Decision** — Each instance runs its own refresh timer. Every refresh message carries its MagicMirror² instance ID and the browser’s request ID. The helper sends a complete selection once all lists selected by that instance have loaded. If any selected list fails to load, the helper sends a refresh error for that instance.
- **Rationale** — MagicMirror² shares one helper across instances and broadcasts its replies. A missing list can change which reminders fall within the instance’s display limit. [MagicMirror² Node helper guide](https://docs.magicmirror.builders/module-development/node-helper.html) · [FR-008](requirements.md#fr-008--display-limit)
- **Consequences** — Each browser instance acts only on matching replies. On success it replaces its rows, clearing them for an empty selection. On failure it shows the error. If a previous complete selection exists, the instance keeps it on screen and marks it stale. The next success clears both indicators. [FR-013](requirements.md#fr-013--refresh-results) · [FR-014](requirements.md#fr-014--refresh-failure-and-recovery)

## List and reminder selection

### AD-DATA-001 — Resolve selectors to a specific iCloud list

- **Context** — A selector starting with `List/` matches a full ID. Other strings select the first matching title in discovery order. [FR-003](requirements.md#fr-003--list-selection)
- **Decision** — The helper resolves selectors within the instance’s account and retains the matched list’s ID, scope, zone name and zone owner for retrieval.
- **Rationale** — Private and shared zones can contain the same ID. The discovered PyiCloud list model distinguishes them. [PyiCloud shared-list routing](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/services/reminders.md#shared-list-routing)
- **Consequences** — An unmatched selector or ambiguous full ID produces a refresh error. Repeated selections of the same list count once, at its first configured position. The helper keeps that original selector position so the browser can apply the list’s colour.

### AD-DATA-002 — Use the list’s ID sequence for manual order

In manual mode, visit lists in configured order. Within each list, use each eligible reminder’s first position in `reminder_ids`, then append any eligible reminders absent from the sequence in PyiCloud return order. An empty sequence uses PyiCloud return order for the entire list. In PyiCloud 2026.11.2, this sequence followed a manual reorder of incomplete top-level reminders and a separate reorder of two incomplete subtasks under one parent. The record order returned by `list_reminders(list).reminders` stayed unchanged in both tests. With completed reminders shown during the sibling move, Apple Reminders, the ID sequence and the mirror all kept a completed subtask of another parent in second place. [FR-007](requirements.md#fr-007--sort-order) · [PyiCloud list mapping](https://github.com/timlaing/pyicloud/blob/2026.11.2/pyicloud/services/reminders/_mappers.py#L63-L111)

### AD-DATA-003 — Apply one limit before grouping rows

- **Context** — Each instance has one display limit across its lists and shows incomplete reminders by default. [FR-005–FR-008](requirements.md#which-reminders-appear)
- **Decision** — On each complete refresh the helper derives original depth from parent links and filters by completion and the three-level depth limit. It sorts the eligible reminders from all selected lists, then takes up to the instance limit. When completed items are hidden, the next eligible reminder can fill a place freed by a completed one. [FR-013](requirements.md#fr-013--refresh-results)
- **Rationale** — In date order, a child due today in the last list can take the only place even when dates are hidden.
- **Consequences** — The helper groups selected rows in configured list order. A child appears beneath its selected parent and keeps its original indentation if the parent misses the cut. [FR-009](requirements.md#fr-009--list-headings)

## Display

### AD-UI-001 — Give the date and time a content-sized column

- **Context** — Titles, notes and URLs share the available width. The mirror owner can style each field independently. [Layout and appearance](requirements.md#layout-and-appearance)
- **Decision** — The browser applies the instance’s configured width to a CSS Grid with a flexible text column and a content-sized date/time column with the due cell at its inline end. The grid aligns list headings and reminder text to the start of the text direction across regions. MagicMirror² positions the panel. Each field has its own CSS class. The browser marks completed rows with a class derived from the reminder’s completion flag.
- **Rationale** — The browser sizes both columns as content changes, keeping titles, notes and URLs aligned.
- **Consequences** — Hiding both date and time gives their space to the text. The browser applies the notes and URL wrap settings independently. CSS controls indentation and truncation. The default stylesheet distinguishes completed titles even when all optional fields are hidden. [FR-005](requirements.md#fr-005--completed-reminders)
