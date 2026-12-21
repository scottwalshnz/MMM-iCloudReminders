# Changelog

## 0.1.5 — 2026-12-22

- Update the PyiCloud client and CLI from 2026.11.2 to 2026.12.1. Reinstall the pinned client on the host or choose an image with the matching version. The module remains read-only and keeps its existing handling of reminders without a manual position.
- Include the [upstream fix for #571](https://github.com/timlaing/pyicloud/pull/578). When PyiCloud creates a top-level reminder in a manually sorted list, it appends the new ID to the existing order. The client also tries a direct query for shared lists before falling back to the shared zone’s history.
- Retire the fixed MagicMirror² 2.37.0 Transition build and the manual build selector. All new images follow `karsten13/magicmirror:wolfi-electron`. Keep the working image locally for offline rollback.
- Use `requirements.txt` as the sole PyiCloud pin. Generate one hashed Python lock per workflow attempt instead of maintaining a second file in Git. Both native runners verify the same lock before installing. Compatible indirect dependencies can change between builds. The image keeps its lock at `/tmp/requirements.lock`.
- Publish on Dockerfile or pin changes on `main`, on the weekly schedule and on manual runs on `main`. Extend offline checks for release triggers, invalid pins, lock integrity on both platforms, mismatched client versions and image tags.
- Separate host setup from [MagicMirrorOS installation](docs/docker-installation.md). Explain how to keep the selected image across restarts, connect an account, update the mounted module independently and restore a working pair offline.
- Update ESLint from 10.16.0 to 10.17.0. The development lockfile updates `eslint-scope` and `@types/estree` and removes `esrecurse` and its types.

## 0.1.4 — 2026-12-21

- [Publisher fix #17](https://github.com/scottwalshnz/MMM-iCloudReminders/pull/17) ships in this tag. Release the runner’s local reference after the anonymous ARM64 pull so Docker can verify AMD64 against the same index.

- Add an optional MagicMirror² Docker image for Linux ARM64 and AMD64. It includes Electron, Python and the PyiCloud 2026.11.2 client and CLI. The image installs hash-locked dependencies in an isolated environment and keeps the upstream service user and startup settings. Existing module settings and reminder behaviour stay the same.
- Offer two builds. `transition` keeps MagicMirror² 2.37.0 on a fixed upstream image. `target` follows the upstream Wolfi Electron image and builds every Tuesday at 03:17 UTC and when the Dockerfile, dependency lock or PyiCloud pin changes on `main`.
- Test both platforms on native GitHub Actions runners. Check the mounted adapter, CLI, private mount permissions, Electron architecture and sample server before comparing versions. Pull requests validate relevant changes. Manual checks on `devl` can retain the ARM64 image for a one-day trial without publishing it to the registry.
- Publish the tested pair from `main` to GitHub Container Registry under a unique build tag. Verify anonymous pulls on both platforms before moving `wolfi-electron` to a current Target build. Transition builds leave that tag unchanged. Preserve earlier releases, licence notices and links to matching sources.
- Document [Docker Compose installation and rollback](docs/docker-installation.md). Pin the public multi-platform index by digest, mount the module and configuration separately, keep the account map read-only and reuse the writable session directory. Retain the previous image so you can roll back offline.

## 0.1.3 — 2026-12-17

- Align list headings, reminder titles, notes, URLs and status messages to the start of the text direction across MagicMirror² regions. The centre panel stays centred on screen, with left-aligned reminders in English. Subtasks retain their indentation and the date column stays at the right edge in English.
- Document the alignment default and show how to restore inherited region alignment in MagicMirror² custom CSS.
- Update the development lint dependency `@stylistic/eslint-plugin` from 6.0.1 to 6.1.0 and lock the new version.

## 0.1.2 — 2026-12-04

- Rename the README configuration heading so the MagicMirror² module directory can find both existing examples. The examples show a minimal setup and how to select a list by full ID when two lists share a title.
- Add a draft 2020-12 configuration schema for all 16 module options. Editors can show required inputs, defaults, choices and numeric limits. The module still resolves iCloud lists and checks CSS values at runtime.
- Declare the Node.js package format as CommonJS for the helper and its support files. ESLint continues to load its ES module configuration.
- Update the development dependency `globals` to 17.15.0 and lock that version. A clean install from the lockfile passes lint with the other five direct lint dependencies at their existing versions.
- Document the requirements for discoverable examples, editor support, the package format and reproducible linting.

## 0.1.1 — 2026-12-04

- Fix manual sorting when some or all manual positions are missing. Within each configured list, rank eligible reminders with a position first, then append the rest in the order PyiCloud returns them. If no positions are supplied, use that order for the whole list. The shared display limit applies across lists in configuration order.
- Document manual sorting and the fallback in the configuration guide, requirements and design notes.
- Upgrade development linting to ESLint 10 and update its JavaScript, CSS, Markdown and Stylistic packages and lockfile. Adjust the lint rules to preserve the existing JavaScript style and remove obsolete CSS suppressions. The lint toolchain requires Node.js 20.19 or later in the 20.x line, 22.13 or later in the 22.x line, or 24 and later.

## 0.1.0 — 2026-12-03

Initial release for MagicMirror². [Setup guide](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/docs/pyicloud-setup.md) · [Configuration options](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#configuration-options) · [Screenshots](https://github.com/scottwalshnz/MMM-iCloudReminders/blob/v0.1.0/README.md#screenshots)

- View reminders from one or more iCloud lists without editing them on the mirror. Select lists by exact title or full ID. Completed reminders are hidden by default.
- Group reminders by list, with optional headings and per-list colours. Subtasks are indented beneath their parents when both are shown.
- Use Apple Reminders order, or sort by title or earliest due date and time. One display limit applies across the selected lists.
- Choose independently whether to show available notes, URLs, due dates and due times.
- If a refresh fails after a successful read, the mirror keeps the last complete result and marks it stale. The next success clears the error and stale label. An empty success clears the old rows.
