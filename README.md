# MMM-iCloudReminders

MMM-iCloudReminders is a read-only [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) display. Each instance refreshes reminders from its selected iCloud lists. Add, edit or complete reminders in Apple Reminders with iCloud sync enabled.

After your edits sync to iCloud, the next successful refresh of all selected lists replaces the displayed reminders. By default the instance shows only incomplete reminders, so that refresh removes any you completed. Set `showCompleted: true` to keep completed reminders visible with a line through their titles. The display clears its reminder rows when none remain.

A failed read shows an error. If an earlier refresh succeeded, its rows stay on screen with a **Stale** label until all selected lists refresh successfully. “No incomplete reminders.” by itself means the last read found none. The same message with **Stale** and an error means the last successful read was empty and the current contents are unknown. If the error is **AUTH**, follow the [host sign-in and renewal instructions](#set-up-pyicloud).

Use the mirror only with trusted clients. MagicMirror² broadcasts the selected reminder text to every connected client using this module. Each instance uses the request identifiers to display its own results.

## On the mirror

<img src="images/screenshot.png" width="360" alt="Weekend errands and Garden jobs, each with a reminder and an indented subtask">

The grouped view keeps each subtask beneath its parent and shows which list it belongs to.

<img src="images/next-due.png" width="360" alt="Water seedlings in Garden jobs, due on 3 December at 07:00">

Sort by date and set `maxReminders` to `1` to see what is due first across both lists.

## Documentation

- [System context](docs/system-context.md) shows how Apple Reminders, iCloud and MagicMirror² fit together.
- [Requirements](docs/requirements.md) describe what the reminders module should do and how it should behave.
- [Architecture](docs/architecture.md) explains how the browser, Node helper and Python adapter share the work.
- [Architectural decisions](docs/architectural-decisions.md) record why the main technical choices were made.
- [Design](docs/design.md) details the planned implementation, including account setup, refresh messages and rendering.

## Installation

### Install

Clone the `devl` branch into your MagicMirror² `modules` directory.

```bash
cd ~/MagicMirror/modules
git clone --branch devl https://github.com/scottwalshnz/MMM-iCloudReminders.git
```

### Set up PyiCloud

Use Python 3.10 or later in the environment that runs the MagicMirror² service. In a container, install the dependency when building the image and mount a persistent session directory outside the web root. On a host, a virtual environment works too. Put its `bin` directory first in the **service's** `PATH` and in your setup shell. For example, a service using `/opt/pyicloud` adds `/opt/pyicloud/bin` ahead of its existing path. Restart the service if you change its environment.

From the module directory in that environment, install the pin. Run the version check as the service user.

```sh
python3 --version
python3 -m pip install -r requirements.txt
python3 -c "from importlib.metadata import version; print(version('pyicloud'))"
```

The last command should print `2026.11.2`. For the following commands use a shell as the mirror service user, inside the service container if applicable. Choose a private directory that the service user owns. Reuse that directory on renewal and after a restart.

**First sign-in and renewal.** Before using the CLI on a running mirror, stop reminder polling for the account and wait for its active adapter process to exit. Replace the example account and directory below with yours. For first sign-in, or when the session expires, run `auth login` and complete any password or Apple verification prompts in your terminal.

```sh
apple_id='owner@example.com'
session_dir='/var/lib/pyicloud'
umask 077
mkdir -p "$session_dir"
chmod 700 "$session_dir"
icloud auth login --username "$apple_id" --session-dir "$session_dir"
```

**List discovery.** With a valid saved session, run the listing directly. Keep the full ID, including the `List/` prefix, and the scope and zone information to distinguish lists with the same title. Resume polling only after the CLI exits.

```sh
icloud reminders lists --username "$apple_id" --session-dir "$session_dir" --format json
```

### Bind the saved account to an alias

Create a private JSON file outside the MagicMirror² web root. Use a short alias for each account. Set `appleId` to the account used for sign-in and `cookieDirectory` to the absolute session path seen by the service. Each alias needs a distinct persistent directory, including after symlinks are resolved.

```json
{
  "home": {
    "appleId": "owner@example.com",
    "cookieDirectory": "/var/lib/pyicloud"
  }
}
```

Give the service user ownership, set the file to mode `0600` and its containing directory and each session directory to `0700`. In the service environment, set `ICLOUD_REMINDERS_ACCOUNTS_FILE` to the file's absolute path. For Docker Compose, for example, add these entries under the mirror service and recreate the container. Replace the host paths with your private paths and reuse any existing session mount.

```yaml
environment:
  ICLOUD_REMINDERS_ACCOUNTS_FILE: /run/reminders/accounts.json
volumes:
  - /srv/mirror/private/accounts.json:/run/reminders/accounts.json:ro
  - /srv/mirror/session:/var/lib/pyicloud
```

### Update

Pull the latest changes from the branch your checkout tracks, then restart MagicMirror².

```bash
cd ~/MagicMirror/modules/MMM-iCloudReminders
git pull --ff-only
```

## Configuration

Add the module to the `modules` array in MagicMirror²’s `config/config.js`, then restart MagicMirror².

### Example configuration

Suppose Apple Reminders has a pink and a blue list both called `Errands`. Run the list discovery command above with `--format text` to see the IDs alongside the list colours. For example, these are the relevant columns in discovery order.

| ID | Title | Color |
| --- | --- | --- |
| `List/00000000-0000-0000-0000-000000000001` | Errands | pink |
| `List/00000000-0000-0000-0000-000000000002` | Errands | blue |

Setting `lists: "Errands"` selects the first list, pink. To display the blue list, copy the second row’s full ID into `config.js` as shown below. Substitute the ID from your own listing.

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

### Configuration options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `account` | String | Required | Non-empty account alias from the host account map. |
| `lists` | String or non-empty array of strings | Required | Each selector is a non-empty exact title or full ID. Selectors starting with `List/` match by ID. A title selects its first exact match in discovery order. An unmatched selector or an ID matching several lists gives a `LIST` error. |
| `listColors` | Plain object | `{}` | Map exact configured selectors to CSS colour strings. An invalid map, key or colour shows a local `CONFIG` error. |
| `initialDelayMs` | Integer | `10000` | Milliseconds before the first tick, from 0 to 2,147,483,647. |
| `refreshIntervalMs` | Integer | `900000` | Milliseconds between ticks, from 1 to 2,147,483,647. |
| `showCompleted` | Boolean | `false` | Include completed reminders and strike through their titles. |
| `sortOrder` | `"manual"`, `"title"` or `"date"` | `"manual"` | Use Apple Reminders order within each list, or rank all selected lists together by title or earliest due time before applying the limit. Date order uses the mirror’s time zone and places undated reminders last. |
| `maxReminders` | Non-negative safe integer | `10` | Maximum number of reminders across all selected lists. Each parent and subtask counts separately. Set to zero for an empty display. |
| `showListTitles` | `true`, `false` or `"auto"` | `"auto"` | Show or hide list headings. Auto shows headings when two or more distinct lists are selected. Only groups with visible reminders get a heading. |
| `showNotes` | Boolean | `true` | Show available reminder notes beneath their titles. |
| `showUrl` | Boolean | `true` | Show each reminder’s URL as plain text beneath its notes or title. |
| `showDueDate` | Boolean | `true` | Show available due dates as `YYYY-MM-DD`, using the mirror host’s date. |
| `showDueTime` | Boolean | `false` | Show available due times as `HH:mm`, alongside the date when visible or on their own. An all-day reminder has no due time. |
| `width` | CSS width string | `"400px"` | Set the display width, capped by the available mirror region. Titles truncate with an ellipsis. Visible dates and times take only the space they need. |
| `wrapNotes` | Boolean | `false` | Wrap visible notes across lines. Otherwise, long notes end in an ellipsis at the title boundary. |
| `wrapUrl` | Boolean | `false` | Wrap visible URLs across lines, including unbroken URLs. Otherwise, long URLs end in an ellipsis at the title boundary. |

### Reminder indentation

The mirror displays parents, children and grandchildren. Each level adds one indentation step, even when a completed ancestor is hidden. The default step is `2em` per level. To use a `4em` step instead, add this rule to your MagicMirror² `custom.css`.

```css
.MMM-iCloudReminders {
  --reminder-indent: 4em;
}
```

## Developer commands

- `npm ci` installs the development dependencies from the lockfile.
- `node --run lint` runs ESLint.
- `node --run lint:fix` applies available ESLint fixes.

## License

Added and modified code is licensed under the [GNU General Public License v3.0 or later](LICENSE). Original [MMM-Template](https://github.com/Dennis-Rosenbaum/MMM-Template) material by Dennis Rosenbaum retains its [MIT licence and copyright notice](LICENSES/MIT-Template.txt).

## Changelog

See the [changelog](CHANGELOG.md) for module changes.
