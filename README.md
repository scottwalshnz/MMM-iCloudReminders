# MMM-iCloudReminders

See what still needs doing at a glance on your [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror). MMM-iCloudReminders shows your chosen Apple Reminders lists in a read-only view, with subtasks beneath their parents.

## Screenshots

<img src="images/screenshot.png" width="360" alt="Weekend errands and Garden jobs, each showing a parent reminder and an indented subtask">

The grouped view shows which list each reminder belongs to and keeps subtasks beneath their parents.

<img src="images/next-due.png" width="360" alt="Water seedlings, due at 07:00 on 3 December, appears alone under Garden jobs">

With `sortOrder: "date"` and `maxReminders: 1`, the mirror shows “Water seedlings”, the earliest reminder across both lists.

## How it works

Add, edit or complete reminders in Apple Reminders with iCloud sync enabled. Once the changes sync, the next successful refresh shows them on the mirror. The mirror shows only incomplete reminders by default, so that refresh removes any you completed. Set `showCompleted: true` to keep them visible with their titles struck through.

A successful refresh with no eligible reminders clears the rows and shows an empty message. A failure before the first success shows an error alone. After a successful refresh, a failure adds the error and a **Stale** label to the last result, even if it was empty. The next success clears both indicators. For **AUTH**, renew the saved session. [Sign-in and renewal](docs/pyicloud-setup.md#sign-in-and-renewal)

MagicMirror² sends reminder text to every connected client using this module, so give access only to trusted clients. Each browser instance checks its instance ID and pending request ID before using a reply.

## Install

### MagicMirrorOS with Electron

Follow the [MagicMirrorOS guide](docs/docker-installation.md). The prebuilt image includes MagicMirror², Electron, Python and the PyiCloud client and CLI. Install the module separately in the mounted `modules` directory, connect your account and choose your lists.

### Without Docker

Use Python 3.11 or later. Clone the module into your MagicMirror² installation.

```sh
cd ~/MagicMirror/modules
git clone https://github.com/scottwalshnz/MMM-iCloudReminders.git
cd MMM-iCloudReminders
```

[Install PyiCloud and connect your account](docs/pyicloud-setup.md#install-the-pinned-client), then [configure the module](#configuration).

## Update

**MagicMirrorOS.** [Update the mounted checkout](docs/docker-installation.md#upgrade-or-roll-back). Change the image when the new [PyiCloud pin](requirements.txt) differs from the installed version or you want a newer MagicMirror² build. Replacing the image leaves the module files unchanged.

**Without Docker.** In a clean checkout on your tracked branch, run

```sh
cd ~/MagicMirror/modules/MMM-iCloudReminders
git pull --ff-only
```

If `requirements.txt` changed, [reinstall the pinned client](docs/pyicloud-setup.md#install-the-pinned-client) in the service environment. Restart MagicMirror².

## Configuration

Add a module entry to the `modules` array in MagicMirror²’s `config/config.js`, then restart MagicMirror².

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `account` | String | Required | Non-empty account alias from the host account map. |
| `lists` | String or non-empty array of strings | Required | Each selector is a non-empty exact title or full ID. Selectors starting with `List/` match by ID. A title selects its first exact match in discovery order. An unmatched selector or an ID matching several lists gives a `LIST` error. |
| `listColors` | Plain object | `{}` | Map exact configured selectors to CSS colour strings. An invalid map, key or colour shows a local `CONFIG` error. |
| `initialDelayMs` | Integer | `10000` | Milliseconds before the first tick, from 0 to 2,147,483,647. |
| `refreshIntervalMs` | Integer | `900000` | Milliseconds between ticks, from 1 to 2,147,483,647. |
| `showCompleted` | Boolean | `false` | Include completed reminders and strike through their titles. |
| `sortOrder` | `"manual"`, `"title"` or `"date"` | `"manual"` | `manual` visits lists in configured order and follows Apple Reminders order within each list, then appends reminders without a manual position in the order PyiCloud returns them. `title` and `date` rank all selected lists together before applying the limit. Date order uses the mirror’s time zone and places undated reminders last. |
| `maxReminders` | Non-negative safe integer | `10` | Maximum number of reminders across all selected lists. Each parent and subtask counts separately. With zero, a successful refresh shows “No incomplete reminders.” or “No reminders.” according to `showCompleted`. |
| `showListTitles` | `true`, `false` or `"auto"` | `"auto"` | Show or hide list headings. Auto shows headings when two or more distinct lists are selected. Only groups with visible reminders get a heading. |
| `showNotes` | Boolean | `true` | Show available reminder notes beneath their titles. |
| `showUrl` | Boolean | `true` | Show each reminder’s URL as plain text beneath its notes or title. |
| `showDueDate` | Boolean | `true` | Show available due dates as `YYYY-MM-DD`, using the mirror host’s date. |
| `showDueTime` | Boolean | `false` | Show available due times as `HH:mm`, alongside the date when visible or on their own. An all-day reminder has no due time. |
| `width` | CSS width string | `"400px"` | Set the display width, capped by the available mirror region. Titles truncate with an ellipsis. Visible dates and times take only the space they need. |
| `wrapNotes` | Boolean | `false` | Wrap visible notes across lines. Otherwise, long notes end in an ellipsis at the title boundary. |
| `wrapUrl` | Boolean | `false` | Wrap visible URLs across lines, including unbroken URLs. Otherwise, long URLs end in an ellipsis at the title boundary. |

### Minimal configuration

Use your host account alias and a list title or full ID.

```js
{
  module: "MMM-iCloudReminders",
  position: "top_left",
  config: {
    account: "home",
    lists: "Errands",
  },
},
```

### Select one of two lists with the same title

Consider Apple Reminders has a pink and a blue list both called `Errands`. Use `--format text` with the listing command to see IDs alongside list colours. [List discovery](docs/pyicloud-setup.md#list-discovery)

The example entries below are in discovery order.

| ID | Title | Color |
| --- | --- | --- |
| `List/00000000-0000-0000-0000-000000000001` | Errands | pink |
| `List/00000000-0000-0000-0000-000000000002` | Errands | blue |

Setting `lists: "Errands"` selects the first list, pink. The entry below selects the blue list by its full ID. Substitute the ID from your own listing.

```js
{
  module: "MMM-iCloudReminders",
  position: "top_left",
  config: {
    account: "home",
    lists: "List/00000000-0000-0000-0000-000000000002",
    listColors: { "List/00000000-0000-0000-0000-000000000002": "coral" },
    initialDelayMs: 2000,
    refreshIntervalMs: 5000,
    showCompleted: true,
    sortOrder: "date",
    maxReminders: 3,
    showListTitles: "auto",
    showNotes: true,
    showUrl: true,
    showDueDate: true,
    showDueTime: true,
    width: "400px",
    wrapNotes: false,
    wrapUrl: false,
  },
},
```

This example displays the blue list from Apple Reminders in coral on the mirror. It requests reminders after two seconds and checks every five seconds. Omit the timing options to use a 10-second delay and a 15-minute interval.

To show both lists in one instance, set `lists: ["Errands", "List/00000000-0000-0000-0000-000000000002"]`. Lists appear in the order selected. Use the same selector strings as keys in `listColors`, such as `{ Errands: "#75beff", "List/00000000-0000-0000-0000-000000000002": "coral" }`. If several selectors identify the same list, the first sets its position and colour, even if that selector has no colour entry. Colour applies to the visible fields even when headings are hidden. By default, selecting two distinct lists shows headings for the groups with visible reminders, even if the limit leaves only one group on screen.

### Reminder indentation

The mirror displays parents, children and grandchildren. Each level adds one indentation step, even when a completed ancestor is hidden. The default step is `2em` per level. To use a `4em` step instead, add this rule to your MagicMirror² `custom.css`.

```css
.MMM-iCloudReminders {
  --reminder-indent: 4em;
}
```

### Text alignment

List headings and reminder text align to the left in English, regardless of where the module sits. To use the region’s text alignment, add this rule to your MagicMirror² `custom.css`.

```css
.MMM-iCloudReminders .reminder-grid {
  text-align: inherit;
}
```

## Documentation

- [System context](docs/system-context.md) shows how Apple Reminders, iCloud and MagicMirror² fit together.
- [Requirements](docs/requirements.md) describe what the reminders module should do and how it should behave.
- [Architecture](docs/architecture.md) explains how the browser, Node helper and Python adapter share the work.
- [Architectural decisions](docs/architectural-decisions.md) record why the main technical choices were made.
- [Design](docs/design.md) details the refresh messages, reminder selection and rendering.

## Developer commands

- `npm ci` installs the development dependencies from the lockfile.
- `node --run lint` runs ESLint.
- `node --run lint:fix` applies available ESLint fixes.

## License

Added and modified code is licensed under the [GNU General Public License v3.0 or later](LICENSE). Original [MMM-Template](https://github.com/Dennis-Rosenbaum/MMM-Template) material by Dennis Rosenbaum retains its [MIT licence and copyright notice](LICENSES/MIT-Template.txt).

## Changelog

See the [changelog](CHANGELOG.md) for module changes.
