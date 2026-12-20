# Run MMM-iCloudReminders with Docker Compose

Use the MagicMirror² image from the [project package](https://github.com/scottwalshnz/MMM-iCloudReminders/pkgs/container/mm-with-pyicloud). It includes Python and the PyiCloud CLI for Linux ARM64 and AMD64. Docker selects your platform when it pulls the index.

## Select an image and mount the module

Choose the digest of a completed, verified release from the package and its workflow summary. A Transition tag has the form `wolfi-electron-v2.37.0-pyicloud-2026.11.2-r<R>`. Replace `<R>` with the published revision. Inspect the versioned tag with `docker buildx imagetools inspect` and use the reported index digest in your Compose project's `.env`.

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

Find source links in the image description and the project repository at the release commit. The image retains upstream notices. The release lock lists the exact Python dependencies, with matching versions on PyPI.

For a missed scheduled check, run the workflow on `main`, select `target` and leave `force` off. Re-enable a disabled schedule in GitHub Actions. The latest accepted digest remains usable while a run is delayed. Use the [transition retirement procedure](mm-docker-image/design.md#retention) before changing the PyiCloud pin.
