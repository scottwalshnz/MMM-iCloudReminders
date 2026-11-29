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
