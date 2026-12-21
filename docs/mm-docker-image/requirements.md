# MagicMirror² Docker image requirements

The [image](system-context.md) supports Linux ARM64 and AMD64. Mirror owners choose when to install a published digest. Both versions below are supported.

## Supported versions

### FR-000 — Transition Version

Keep `transition` available for manual builds. Use MagicMirror² **2.37.0** and `pyicloud[cli]==2026.11.2` on both platforms. Pin `karsten13/magicmirror:wolfi-electron-v2.37.0` to this upstream index.

```text
sha256:1de4dec6fd5e1f05bfcf77a60d78907510d7c0def51889c15f4966df627efb8e
```

Reject a mismatch. A transition build leaves rolling and existing version tags untouched. Retirement requires a separate maintainer decision.

### FR-001 — Rolling base

For `target`, resolve `karsten13/magicmirror:wolfi-electron` once. Both native builds use that index. Only a verified, current target may move `wolfi-electron`.

### FR-002 — Independent client version

The [root requirement](../../requirements.txt) selects PyiCloud and its CLI. Keep one reproducible hashed lock for both platforms. A base update leaves the pin intact. Retain the current pin while transition support is required. [Module AD-DEP-001](../architectural-decisions.md#ad-dep-001--pin-pyicloud-to-2026112) governs subsequent upgrades.

## Build and publish

### FR-003 — Events and recovery

Validate relevant pull requests read-only. Manual runs on `devl` build and verify either version on both platforms without package writes. Allow an optional one-day ARM64 download for a local trial. Manual runs on `main` publish the selected version. Build the target weekly and on changes to image inputs on `main`. Retry on the same branch with a fresh [workflow run](design.md#workflow-entry-points).

### FR-004 — Independent builds

Each release run builds both platforms from the same commit and base, even if the inputs are unchanged. A retry starts both builds again. No release history, reservation or earlier run's files are required.

### FR-005 — Native verification

Both platforms must pass the [native checks](design.md#native-checks) without signing in. Require matching MagicMirror² versions and the pinned client. Report the failed platform and step. A failure prevents publication of the pair.

### FR-006 — Release identity

Publish the two tested manifests as one public index in `ghcr.io/scottwalshnz/mm-with-pyicloud`. Give each run attempt a [unique tag](design.md#image-references) and report the index digest for installation. Preserve existing permanent tags and digests.

### FR-007 — Safe promotion

Serialise publication. Verify anonymous pulls of both platforms by index digest before updating rolling. Leave rolling alone on failed checks, a stale target or a transition build. A release never changes a host's pinned digest.

## Operating constraints

### NFR-001 — Compatibility

Preserve the base service identity, groups, entry point, command and working directory. Use Python 3.11 or later and hashed wheels. Support a mounted module, read-only account map and persistent writable session outside the web root.

### NFR-002 — Trust and privacy

Default to read-only access. Only the publisher on the project's trusted `main` can write packages. It never runs candidate images. Pin actions to reviewed commit SHAs. Use synthetic data and keep credentials, private configuration and sessions out of images, artefacts and logs.

### NFR-003 — Distribution

Preserve inherited notices and [link to upstream sources](design.md#distribution). Review the dependencies we add. Flag gaps as warnings and continue publication.

### NFR-004 — Operating budget

Aim for $0 using standard public GitHub runners and GHCR. Keep one workflow and a few small helpers. Prefer standard Docker tooling to custom registry code.

### NFR-005 — Retention

Keep published images available by digest after temporary build files expire. Preserve the original Transition Version, earlier tags and required source copies. Mirror owners retain the previous local image for offline rollback.
