# MMM-iCloudReminders

*MMM-iCloudReminders* is a [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) module in development. It will display incomplete reminders from a list you continue to manage in Apple Reminders. The list must be stored in iCloud, with iCloud sync enabled for Reminders.

This repository currently contains the starter module. The planned integration will use the PyiCloud Python library to retrieve the reminders.

## Screenshot

![Example of MMM-Template](./example_1.png)

## Installation

### Install

In your terminal, go to the modules directory and clone the repository:

```bash
cd ~/MagicMirror/modules
git clone [GitHub url]
```

### Update

Go to the module directory and pull the latest changes:

```bash
cd ~/MagicMirror/modules/MMM-iCloudReminders
git pull
```

## Configuration

To use this module, you have to add a configuration object to the modules array in the `config/config.js` file.

### Example configuration

Minimal configuration to use the module:

```js
    {
        module: 'MMM-iCloudReminders',
        position: 'lower_third'
    },
```

Configuration with all options:

```js
    {
        module: 'MMM-iCloudReminders',
        position: 'lower_third',
        config: {
            exampleContent: 'Welcome world'
        }
    },
```

### Configuration options

Option|Possible values|Default|Description
------|------|------|-----------
`exampleContent`|`string`|not available|The content to show on the page

## Sending notifications to the module

Notification|Description
------|-----------
`TEMPLATE_RANDOM_TEXT`|Payload must contain the text that needs to be shown on this module

## Developer commands

- `npm install` - Install devDependencies like ESLint.
- `node --run lint` - Run linting and formatter checks.
- `node --run lint:fix` - Fix linting and formatter issues.

## License

This module is licensed under the GNU General Public License v3.0 or later. See [LICENSE](LICENSE). It is based on [MMM-Template](https://github.com/Dennis-Rosenbaum/MMM-Template) by Dennis Rosenbaum, originally licensed under MIT. The original licence and copyright notice are retained in [LICENSES/MIT-Template.txt](LICENSES/MIT-Template.txt).

## Changelog

All notable changes to this project will be documented in the [CHANGELOG.md](CHANGELOG.md) file.
