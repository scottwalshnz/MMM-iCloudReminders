# Install on MagicMirrorOS

Use this guide for a working [MagicMirrorOS](https://github.com/guysoft/MagicMirrorOS) Electron display on Linux ARM64 or AMD64. MagicMirrorOS manages the host and display. Our [MagicMirror² image](https://github.com/scottwalshnz/MMM-iCloudReminders/pkgs/container/mm-with-pyicloud) extends `karsten13/magicmirror:wolfi-electron` with PyiCloud and its CLI. Python is included.

## Keep a way back

Before installing or updating, save your `.env`, overrides and `/opt/mm/mounts/config/config.js` privately. Include `config.js.template` if present. Keep the running image locally under an unused tag. Choose a fresh name each time.

```sh
cd /opt/mm/run
docker image tag "$(docker inspect -f '{{.Image}}' "$(docker compose ps -q magicmirror)")" mm-local:before-reminders
```

## Install the module and image

1. Clone the module into the mounted directory. Run these commands in the existing Compose project. Leave its configuration entry out until sign-in succeeds.

   ```sh
   cd /opt/mm/run
   docker compose exec magicmirror git -C /opt/magic_mirror/modules clone https://github.com/scottwalshnz/MMM-iCloudReminders.git
   cat /opt/mm/mounts/modules/MMM-iCloudReminders/requirements.txt
   ```

2. Choose a [successful publication on main](https://github.com/scottwalshnz/MMM-iCloudReminders/actions/workflows/docker-image.yml) with the same PyiCloud version and a compatible MagicMirror² version. Copy the full `ghcr.io/…@sha256:…` index reference from the **Verified target** summary.

3. In `/opt/mm/run`, merge this setting into `compose.override.yaml`, replacing the placeholder. The [Electron installer](https://gitlab.com/khassel/magicmirror/-/blob/master/install/install.sh) can reset `MM_IMAGE` in `.env` at startup. The override keeps your selection. If you set `COMPOSE_FILE`, include the override after the base file. Preserve existing display and configuration mounts.

   ```yaml
   services:
     magicmirror:
       image: ghcr.io/scottwalshnz/mm-with-pyicloud@sha256:<index-hex>
   ```

4. [Create the account map](pyicloud-setup.md#bind-the-saved-account-to-an-alias) and private session directory on the host. Add the [read-only map and writable session mounts](pyicloud-setup.md#with-docker-compose) under the same `magicmirror` service. Reuse an existing session.

5. Confirm the effective image matches your digest before pulling and recreating the display service.

   ```sh
   cd /opt/mm/run
   docker compose config --images
   docker compose pull magicmirror
   docker compose up -d --no-deps --pull never --force-recreate magicmirror
   docker compose exec magicmirror sh
   ```

6. In that shell, [sign in](pyicloud-setup.md#sign-in-and-renewal) if necessary and [find your lists](pyicloud-setup.md#list-discovery). Exit the shell. Add the [module configuration](../README.md#configuration) to `/opt/mm/mounts/config/config.js` or its `config.js.template` if present. Run `docker compose restart magicmirror` from `/opt/mm/run`. Reload connected browsers. Confirm the display returns and your chosen lists refresh without an error or **Stale** label.

## Upgrade or roll back

[Save the working installation](#keep-a-way-back). In `/opt/mm/run`, inspect the mounted module. Record the current commit for recovery. Continue only on a clean tracking branch.

```sh
module=/opt/magic_mirror/modules/MMM-iCloudReminders
docker compose exec magicmirror git -C "$module" rev-parse HEAD
docker compose exec magicmirror git -C "$module" fetch
docker compose exec magicmirror git -C "$module" status -sb
docker compose exec magicmirror python3 -c 'from importlib.metadata import version; print(version("pyicloud"))'
docker compose exec magicmirror git -C "$module" show '@{upstream}:requirements.txt'
```

Stop if the checkout is ahead, has diverged or contains edits. If startup changed only executable bits, confirm with `git diff --summary` in the checkout. Run `docker compose exec magicmirror git -C "$module" config core.fileMode false` from `/opt/mm/run` and check status again.

If the running version differs from the new pin, select a matching digest, check the override and pull the image as above before updating the module. Keep the working pair until a matching image is available.

```sh
docker compose exec magicmirror git -C "$module" merge --ff-only '@{upstream}' &&
  docker compose up -d --no-deps --pull never --force-recreate magicmirror
```

Check the display and a fresh result. For an image-only update, leave the module checkout in place and match its pin.

To recover offline, restore the saved settings. If you updated the module, as the checkout owner switch its clean checkout back to the recorded commit with `git switch --detach <saved-commit>` in `/opt/mm/mounts/modules/MMM-iCloudReminders`. In the override set `image: mm-local:before-reminders` using your saved tag and add `pull_policy: never`. Keep the session directory. Check the effective image and start the cached copy.

```sh
cd /opt/mm/run
docker compose config --images
docker compose up -d --no-deps --force-recreate --pull never magicmirror
```

Check the display and confirm a successful refresh when connectivity returns.
