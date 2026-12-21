# Set up PyiCloud

## Install the pinned client

Use Python 3.11 or later in the environment that runs the MagicMirror² service. The adapter uses `datetime.UTC`, which Python added in 3.11. The module and Docker build share the [PyiCloud CLI pin](../requirements.txt).

On [MagicMirrorOS](docker-installation.md), the prebuilt image includes Python and the pinned client. Skip the host installation commands below.

For a host installation, create a virtual environment as the service user.

```sh
python3 -m venv "$HOME/.venvs/pyicloud"
export PATH="$HOME/.venvs/pyicloud/bin:$PATH"
```

Put the same absolute `bin` path first on the service’s `PATH`. Restart the service if you change its environment.

From the module directory in that environment, install the pin and run the version check as the service user.

```sh
python3 --version
python3 -m pip install -r requirements.txt
python3 -c "from importlib.metadata import version; print(version('pyicloud'))"
```

The last command should print the version after `==` in `requirements.txt`.

## Pause and resume reminder polling

Before using the CLI, set `disabled: true` beside `module` and `position` in each MagicMirror² module entry that uses this account. Restart MagicMirror² and reload any other connected browser clients that used those entries so their old timers stop. Wait for the account’s active adapter to exit. Keep the service environment available for the CLI.

After the last CLI command exits, restore each entry’s previous `disabled` setting. Restart MagicMirror² and reload the other browser clients to resume polling.

## Sign-in and renewal

Use a shell as the mirror service user, inside its container if applicable. Choose a private session directory the service user owns. For the example path below, have an administrator create it first if necessary. Reuse it when renewing the session and after restarting the service.

Pause polling and wait for the adapter before signing in. [Pause and resume reminder polling](#pause-and-resume-reminder-polling)

Replace the example account and directory with yours. At first sign-in, or when the session expires, run `auth login` and complete any Apple password or verification prompts in your terminal.

```sh
apple_id='owner@example.com'
session_dir='/var/lib/pyicloud'
umask 077
mkdir -p "$session_dir"
chmod 700 "$session_dir"
icloud auth login --username "$apple_id" --session-dir "$session_dir"
```

## Bind the saved account to an alias

Create a private `accounts.json` on the host, outside the MagicMirror² web root. Both setups below use `/srv/mirror/private/accounts.json`. In this example, setting `account: "home"` in the module’s `config` in `config/config.js` selects the saved session for `owner@example.com`.

```json
{
  "home": {
    "appleId": "owner@example.com",
    "cookieDirectory": "/var/lib/pyicloud"
  }
}
```

Use the Apple ID from sign-in for `appleId`. Set `cookieDirectory` to the absolute path of its `--session-dir` as seen by MagicMirror². Each alias needs its own persistent session directory, even after symlinks are resolved.

Make the service user the owner of the account file, its private parent directory and each session directory. Set the file to mode `0600` and the directories to `0700`.

### Without Docker

Use host paths for both the account file and the session directory. If a shell script launches MagicMirror², add this line before its start command, then restart MagicMirror² through that launcher.

```sh
export ICLOUD_REMINDERS_ACCOUNTS_FILE=/srv/mirror/private/accounts.json
```

If a service manager launches MagicMirror² directly, put the variable in its service configuration. For a systemd system service, run `sudo systemctl edit magicmirror.service` and add this setting, substituting your unit name in the commands.

```ini
[Service]
Environment="ICLOUD_REMINDERS_ACCOUNTS_FILE=/srv/mirror/private/accounts.json"
```

Save the override and run `sudo systemctl restart magicmirror.service`. The service reads the setting on each start. [systemctl reference](https://www.freedesktop.org/software/systemd/man/latest/systemctl)

### With Docker Compose

Under the MagicMirror² service in your Compose file, mount the account file read-only (`ro`) and the persistent session directory read-write (`rw`) so PyiCloud can update the session. Each mount lists the host path first, then the container path and access mode.

```yaml
environment:
  ICLOUD_REMINDERS_ACCOUNTS_FILE: /run/reminders/accounts.json
volumes:
  - /srv/mirror/private/accounts.json:/run/reminders/accounts.json:ro
  - /srv/mirror/session:/var/lib/pyicloud:rw
```

Replace `/srv/mirror/session` with the host directory that holds your saved session. Use the container paths for `ICLOUD_REMINDERS_ACCOUNTS_FILE` and `cookieDirectory`. If the session already has a persistent mount, reuse it and use its container path for `cookieDirectory`.

On MagicMirrorOS, return to [Install the module and image](docker-installation.md#install-the-module-and-image) to start the service and sign in.

## List discovery

With a valid saved session, stop polling and wait for the adapter before running the listing as the service user. [Pause and resume reminder polling](#pause-and-resume-reminder-polling)

Replace the example account and directory with the ones you use for the saved session.

```sh
apple_id='owner@example.com'
session_dir='/var/lib/pyicloud'
icloud reminders lists --username "$apple_id" --session-dir "$session_dir" --format json
```

Keep the full ID, including the `List/` prefix, and the scope and zone information to distinguish lists with the same title. Use `--format text` to see their colours alongside the IDs. Resume polling only after the CLI exits.

Before enabling the module, check that the [account alias](#bind-the-saved-account-to-an-alias) matches your [module configuration](../README.md#configuration).
