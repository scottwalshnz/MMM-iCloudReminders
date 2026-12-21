# MMM-iCloudReminders architecture

MMM-iCloudReminders gives the mirror a read-only view of lists people manage in Apple Reminders. Each instance displays one or more lists from one iCloud account and shows incomplete reminders by default. Two instances can share an account while keeping their own list selections, schedules and displays. [System context](system-context.md) · [FR-001](requirements.md#fr-001--read-only-display) · [FR-002](requirements.md#fr-002--independent-instances) · [FR-005](requirements.md#fr-005--completed-reminders)

## Runtime and ownership

The display browser can run on the mirror host or on another trusted screen. One Node helper serves all instances of this module on the MagicMirror² server. Each refresh that reaches the front of its account queue starts a local Python adapter. The adapter opens the saved iCloud session, keeps the discovered list models until retrieval finishes, then exits. [Runtime decision diagram](architectural-decisions.md#magicmirror-runtime) · [AD-INT-002](architectural-decisions.md#ad-int-002--call-python-from-the-node-helper)

```mermaid
flowchart TB
    subgraph Browser["MagicMirror² browser"]
        A["Instance A"]
        B["Instance B"]
    end
    subgraph Host["Mirror host"]
        H["Shared Node helper"]
        P["Python adapter and PyiCloud"]
        M[("Private account map<br/>and saved sessions")]
        H <-->|JSON over stdio| P
        P --- M
    end
    A <-->|module socket| H
    B <--> H
    P <-->|read lists and reminders| C["iCloud Reminders"]
```

| Component | Responsibility |
| --- | --- |
| Browser instance | Owns its timer, display options, last complete selection and current error. Builds the rows and headings in its mirror region. |
| Shared Node helper | Owns each refresh from list selection to one result or error. It sees all candidates for the instance’s display limit. |
| Python adapter | Discovers lists and reads reminders. Maps PyiCloud objects to JSON while preserving list identity, order and parentage. |
| iCloud Reminders | Stores the synced list contents, relationships and ordering. People make changes through Apple Reminders. |

An instance’s initial delay and interval belong with its browser timer. Selection rules belong with the helper because they compare reminders across lists. The adapter isolates the library-specific calls and record formats. [FR-004](requirements.md#fr-004--fetch-timing) · [FR-008](requirements.md#fr-008--display-limit) · [AD-INT-001](architectural-decisions.md#ad-int-001--read-icloud-lists-through-pyicloud)

## Identity and credentials

The account map stays on the host. The module socket accepts requests for its configured aliases and broadcasts results, including reminder text, to connected clients. The mirror owner therefore grants access only to clients trusted with those accounts’ reminder data. Within a client, the instance ID and request ID route a reply to the view that requested it and prevent an old reply from replacing newer rows. [AD-RUN-001](architectural-decisions.md#ad-run-001--route-each-refresh-by-instance-id) · [MagicMirror² Node helper guide](https://docs.magicmirror.builders/module-development/node-helper.html)

Each alias names one Apple ID and one private session directory. The saved session is the credential for unattended reads. PyiCloud can update its files while reading reminders, so one process owns a directory at a time. The helper serves same-account requests in arrival order and gives each its full execution time once it reaches the front. Other accounts can refresh concurrently. The operator takes over the directory briefly for CLI sign-in or maintenance. [FR-002](requirements.md#fr-002--independent-instances) · [AD-INT-002](architectural-decisions.md#ad-int-002--call-python-from-the-node-helper) · [Account setup](design.md#account-setup) · [PyiCloud session ownership](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/guides/compatibility.md#saved-state-permissions-and-ownership)

Within an account, several lists can share a title. The helper takes the first match in discovery order. A full list ID can also occur in more than one zone. The helper retains the list ID, scope, zone name and zone owner so Python can read the intended list. A repeated selection counts once at its first position. The browser uses that selector’s position to look up the group’s local list colour. An unmatched selector or ambiguous full ID produces a refresh error. [FR-003](requirements.md#fr-003--list-selection) · [AD-DATA-001](architectural-decisions.md#ad-data-001--resolve-selectors-to-a-specific-icloud-list) · [PyiCloud shared-list routing](https://github.com/timlaing/pyicloud/blob/2026.11.2/docs/services/reminders.md#shared-list-routing)

## From iCloud records to a mirror view

The adapter returns records from every selected list. The helper orders the eligible reminders and chooses the rows before the browser lays them out. [FR-005–FR-008](requirements.md#which-reminders-appear) · [AD-DATA-003](architectural-decisions.md#ad-data-003--apply-one-limit-before-grouping-rows)

```mermaid
flowchart LR
    F["Find depth<br/>and filter"] --> R["Rank across lists<br/>and apply one limit"]
    R --> G["Group by list<br/>and parent"] --> B["Render list colour<br/>and original depth"]
```

In manual order the helper visits each configured list in turn. Within each list it uses the ordered reminder IDs, then appends eligible reminders without a position in the order PyiCloud returned them. An empty ID sequence uses that return order for the whole list. The device checks cover incomplete top-level reminders, two reordered sibling subtasks and a stationary completed subtask. With date sorting, a child can take the last place while its undated parent misses the cut. The helper preserves original depth so the browser can still indent the child correctly. [AD-DATA-002](architectural-decisions.md#ad-data-002--use-the-lists-id-sequence-for-manual-order) · [Selection algorithm](design.md#from-list-records-to-display-rows)

The browser controls how those rows fit the mirror. Hiding dates changes the space available to the title while preserving the helper’s due-date ranking. The browser applies instance visibility and wrapping options, gives each field its own CSS class and lets the grid size the date/time column to its contents. A completion class also distinguishes a completed reminder when only its title is visible. [Layout and appearance](requirements.md#layout-and-appearance) · [AD-UI-001](architectural-decisions.md#ad-ui-001--give-the-date-and-time-a-content-sized-column)

## Completion and recovery

One instance’s selected lists form the unit of success. A reminder from the last list read can outrank every earlier candidate. A failed read therefore discards that refresh’s partial results. The browser receives either all selected rows or one error. Someone can still edit a reminder in iCloud between the underlying reads. [AD-RUN-001](architectural-decisions.md#ad-run-001--route-each-refresh-by-instance-id) · [FR-008](requirements.md#fr-008--display-limit)

```mermaid
stateDiagram-v2
    direction LR
    state "Loading" as Initial
    state "Error only" as NoResult
    state "Fresh (rows or empty)" as Fresh
    state "Last result, stale with error" as Stale
    [*] --> Initial
    Initial --> Fresh: success
    Initial --> NoResult: failure
    NoResult --> Fresh: success
    Fresh --> Stale: failure
    Stale --> Fresh: success
```

Each success clears the error and stale indication. An empty success also clears rows and headings. A later failure can mark even that empty selection stale. These states live in browser memory. Reloading the browser starts the instance at *Loading*. Restarting only the helper leaves the open browser’s rows intact. If its outstanding request gets no reply, its watchdog records the failure and the next scheduled refresh retries. [FR-013](requirements.md#fr-013--refresh-results) · [FR-014](requirements.md#fr-014--refresh-failure-and-recovery) · [Instance lifecycle](design.md#instance-lifecycle-and-socket-messages)

## Installing the integration

The mirror service uses Python 3.11 or later and the [pinned PyiCloud client](../requirements.txt) with its CLI. The owner completes Apple’s sign-in in that environment. The README shows how to select one of two lists with the same title. A change to the pin calls for rechecking shared-list routing and manual order. [PyiCloud setup](pyicloud-setup.md) · [AD-DEP-001](architectural-decisions.md#ad-dep-001--pin-pyicloud-in-requirementstxt) · [NFR-003](requirements.md#nfr-003--installation-and-configuration-guidance)
