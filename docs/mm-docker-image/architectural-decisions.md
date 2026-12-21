# MagicMirror² Docker image architectural decisions

The module maintainer owns the image and its release workflow. Mirror owners control deployment.

## Build inputs

### AD-IMG-001 — Resolve one base for both platforms

Resolve the [rolling base](requirements.md#fr-001--rolling-base) once. Both native runners use the same digest so a moving tag cannot mix releases. A missing platform stops the build.

### AD-IMG-002 — Derive the lock from the module pin

Generate one hashed lock per attempt from the [module pin](../../requirements.txt). Both platforms install identical locked versions where applicable. Compatible indirect dependencies can change between runs. This lets Dependabot propose one editable pin without a second lock update. Install the wheels in an isolated environment using the base's Python. The [launcher](../../adapter-exchange.js) finds it via `PATH`. Mount the real adapter for tests so the image needs neither a copy of the module nor a second list of imports. [FR-002](requirements.md#fr-002--independent-client-version)

## Release controls

### AD-REL-001 — Promote the tested pair

Use the same read-only native checks on `devl` and `main` so maintainers can verify the image before a merge. Only a trusted `main` job publishes its own tested pair. This avoids a second build and keeps package credentials away from candidate code. Verify anonymous access before updating rolling. [FR-005](requirements.md#fr-005--native-verification) · [NFR-002](requirements.md#nfr-002--trust-and-privacy)

### AD-REL-002 — Reuse upstream metadata

Trust upstream engineering and tests. Preserve notices, reuse [versioned source links](design.md#distribution) and review the dependencies we introduce. Report gaps as warnings. This keeps maintenance focused on the integration. [NFR-003](requirements.md#nfr-003--distribution)

### AD-REL-003 — Give each build its own identity

Use the GitHub run ID and attempt in each [release tag](design.md#image-references). The registry holds the images and the Actions summary identifies the build. This removes sequential revision allocation, a separate release database and one-time registry setup. The weekly build may repeat unchanged work. [FR-004](requirements.md#fr-004--independent-builds) · [FR-006](requirements.md#fr-006--release-identity)

### AD-REL-004 — Retry the whole build

A fresh run costs less to maintain than restoring an interrupted upload. Keep published digests intact. Only a verified build from the current base and `main` tip can update the rolling tag. On failure, fix the cause and run both platforms again. [FR-007](requirements.md#fr-007--safe-promotion) · [NFR-005](requirements.md#nfr-005--retention)
