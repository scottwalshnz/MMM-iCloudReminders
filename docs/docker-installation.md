# Run MMM-iCloudReminders with Docker Compose

Use the MagicMirror² image from the [project package](https://github.com/scottwalshnz/MMM-iCloudReminders/pkgs/container/mm-with-pyicloud). It includes Python and the PyiCloud CLI for Linux ARM64 and AMD64. Docker selects your platform when it pulls the index.

## Select an image and mount the module

Choose a [workflow run](https://github.com/scottwalshnz/MMM-iCloudReminders/actions/workflows/docker-image.yml) on `main` with a successful `publish` job and a verified index digest in its summary. Validation alone publishes no image. The Target image follows the upstream Wolfi Electron image. Only a verified, current target updates `wolfi-electron`.

Each published build has its own tag, `wolfi-electron-v<M>-pyicloud-<P>-target-<run_id>-<run_attempt>`, where M and P are the installed versions. Earlier [tags and digests](mm-docker-image/design.md#retention) remain available. Inspect the full image reference with `docker buildx imagetools inspect`. Match its index digest to the successful run summary and pin it in your Compose project's `.env`.

```dotenv
MM_IMAGE=ghcr.io/scottwalshnz/mm-with-pyicloud@sha256:<published-index-hex>
```

Use the variable in the existing MagicMirror service. If your deployment already uses `MM_IMAGE`, update the existing value. Retain your existing display and configuration mounts.

```yaml
services:
  magicmirror:
    image: "${MM_IMAGE:?Set MM_IMAGE in .env}"
```

Clone the [module repository](https://github.com/scottwalshnz/MMM-iCloudReminders) into the host directory mounted as MagicMirror's `modules` directory. Add a module instance to [your configuration](../README.md#configuration). Follow the [Docker Compose account and session mounts](pyicloud-setup.md#with-docker-compose). The image supplies the Python environment. Keep the account map read-only and the existing session writable and persistent.

## Start the display and connect an account

Run the commands in the Compose project directory. Substitute your service name if it differs.

```sh
docker compose pull magicmirror
docker compose up -d magicmirror
```

Reuse a working saved session. On first use or after the session expires, open a shell with `docker compose exec magicmirror sh` and follow [sign-in and renewal](pyicloud-setup.md#sign-in-and-renewal) and [account binding](pyicloud-setup.md#bind-the-saved-account-to-an-alias). [Pause polling](pyicloud-setup.md#pause-and-resume-reminder-polling) and let active reads finish before using the CLI on the same account. Enter credentials and verification codes locally.

## Upgrade or roll back

Save the current index digest and retain its local image. Update `MM_IMAGE` to the new tested digest. Check the effective image with `docker compose config --images`. Pull and recreate only the MagicMirror service with `docker compose up -d --no-deps magicmirror`. Verify the display and a reminders refresh.

To roll back, restore the previous digest and recreate the service. For offline recovery, keep the previous image in the local cache and use `docker compose up -d --no-deps --pull never magicmirror`. Keep the same mounts in either direction.

## Source and release maintenance

Find source links in the image description and the project repository at the release commit. The image retains upstream notices. Use `docker compose exec magicmirror cat /tmp/requirements.lock` to see the Python packages and hashes selected for that build.

Dependabot proposes weekly [PyiCloud pin](../requirements.txt) updates to `devl` when available. Both native builds test the proposed pin. Review the change before merging it. A merge to `devl` alone leaves published images unchanged.

The workflow publishes every Tuesday at 03:17 UTC and when the Dockerfile or the pin changes on `main`. For a missed build, choose **Run workflow** on `main`. Re-enable a disabled schedule in GitHub Actions.

To verify the image before release, choose **Run workflow** on `devl`. Both native jobs and `compare` must pass and `publish` must be skipped. The optional [ARM64 trial download](mm-docker-image/design.md#native-checks) is public to signed-in readers for up to one day. Leave it off for routine checks.

After a failure, correct the cause and start a fresh run on the same branch. Both platforms must rebuild together. Ignore tags from incomplete runs. Keep the current digest until you choose to upgrade.
