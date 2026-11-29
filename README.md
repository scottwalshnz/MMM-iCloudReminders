# MMM-iCloudReminders

MMM-iCloudReminders is a [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) module in development. The current starter displays configurable example text and requests random text from its Node helper every three seconds.

The planned integration will use PyiCloud to display incomplete reminders from lists you manage in Apple Reminders with iCloud sync enabled.

## Documentation

- [System context](docs/system-context.md) shows how Apple Reminders, iCloud and MagicMirror² fit together.
- [Requirements](docs/requirements.md) describe what the reminders module should do and how it should behave.
- [Architecture](docs/architecture.md) explains how the browser, Node helper and Python adapter share the work.
- [Architectural decisions](docs/architectural-decisions.md) record why the main technical choices were made.
- [Design](docs/design.md) details the planned implementation, including account setup, refresh messages and rendering.

## Screenshot

![Starter module displaying example text](./example_1.png)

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

**First sign-in and renewal.** Before using the CLI on a running mirror, stop reminder polling for the account and wait for its active adapter process to exit. The starter does not poll iCloud. Replace the example account and directory below with yours. For first sign-in, or when the session expires, run `auth login` and complete any password or Apple verification prompts in your terminal.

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

The starter runs with this entry.

```js
{
  module: "MMM-iCloudReminders",
  position: "lower_third",
},
```

Set `exampleContent` to customise the text.

```js
{
  module: "MMM-iCloudReminders",
  position: "lower_third",
  config: {
    exampleContent: "Welcome world",
  },
},
```

### Configuration options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `exampleContent` | String | `""` | Text shown at startup and prepended to subsequent updates. |

## Sending notifications to the module

Another MagicMirror² module can send `TEMPLATE_RANDOM_TEXT` with a text payload to update the starter display. The starter prepends `exampleContent` and displays the result until the next update. See the [MagicMirror² module notification guide](https://github.com/MagicMirrorOrg/MagicMirror-Documentation/blob/master/module-development/core-module-file.md#thissendnotificationnotification-payload).

## Developer commands

- `npm ci` installs the development dependencies from the lockfile.
- `node --run lint` runs ESLint.
- `node --run lint:fix` applies available ESLint fixes.

## License

Added and modified code is licensed under the [GNU General Public License v3.0 or later](LICENSE). Original [MMM-Template](https://github.com/Dennis-Rosenbaum/MMM-Template) material by Dennis Rosenbaum retains its [MIT licence and copyright notice](LICENSES/MIT-Template.txt).

## Changelog

See the [changelog](CHANGELOG.md), which still contains the starter template entries.
