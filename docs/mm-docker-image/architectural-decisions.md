# MagicMirror² Docker image architectural decisions

The module maintainer owns the public image and workflow.

## Build inputs

### AD-IMG-001 — Resolve one base for both platforms

- **Context** — The [transition](requirements.md#fr-000--transition-version) uses a known version. The [target](requirements.md#fr-001--rolling-base) follows a moving tag.
- **Decision** — Build both platforms from one index digest. Use the recorded transition digest or resolve the rolling tag at selection.
- **Rationale** — Separate lookups could mix versions. Tag names alone miss upstream rebuilds.
- **Consequences** — A missing platform stops the pair. A [freshness check](design.md#publication-order) can veto promotion but cannot change the chosen base.

### AD-IMG-002 — Derive the lock from the module pin

- **Context** — The [launcher](../../adapter-exchange.js) calls `python3` by name. [Module AD-DEP-001](../architectural-decisions.md#ad-dep-001--pin-pyicloud-to-2026112) governs upgrades.
- **Decision** — Generate one hashed lock from the root pin. Use [Wolfi Electron’s Python](https://gitlab.com/khassel/magicmirror/-/blob/master/build/apko-gen.yaml) in an isolated environment. Test the mounted adapter directly.
- **Rationale** — This avoids a second client pin, an extra operating system install and a second list of adapter imports.
- **Consequences** — Both platforms need a compatible interpreter and wheels matching the lock. Keep the module outside the image and preserve the [base runtime](architecture.md#runtime-boundary). [FR-002](requirements.md#fr-002--independent-client-version) · [NFR-001](requirements.md#nfr-001--compatibility)

## Release controls

### AD-REL-001 — Promote the tested pair

- **Context** — A native dependency may work on only one platform.
- **Decision** — Run the same checks on both platforms. Publish the tested pair directly to public GHCR from trusted `main` runs.
- **Rationale** — A rebuild could change the tested bytes. A separate publisher keeps write access out of the native jobs.
- **Consequences** — [Workflow artefacts are downloadable](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts). Include only public files. Verify anonymous pulls before moving aliases. [FR-003](requirements.md#fr-003--events-and-recovery) · [FR-005](requirements.md#fr-005--native-verification) · [NFR-002](requirements.md#nfr-002--trust-and-privacy)

### AD-REL-002 — Reuse upstream metadata

- **Context** — The image extends an existing MagicMirror² distribution with PyiCloud.
- **Decision** — Trust upstream engineering and testing. Preserve inherited notices, reuse [upstream source links](design.md#distribution) and review the dependencies we add.
- **Rationale** — This keeps maintenance focused on our changes and their integration with the base.
- **Consequences** — Source and notice gaps produce warnings. Publication and promotion continue. [NFR-003](requirements.md#nfr-003--distribution) · [NFR-004](requirements.md#nfr-004--operating-budget)

### AD-REL-003 — Isolate release histories

- **Context** — A forced transition rebuild may postdate a rolling release.
- **Decision** — Keep a single [JSON history](design.md#publication-records) in GHCR. Compare inputs with the last successful entry for the requested selection.
- **Rationale** — At this release frequency one small file can answer which inputs succeeded, who owns a version alias and which revision comes next.
- **Consequences** — One write records the outcome and clears the reservation. Keep the history after transition ends. [FR-004](requirements.md#fr-004--change-detection) · [NFR-005](requirements.md#nfr-005--retention)

### AD-REL-004 — Allocate revisions under one writer

- **Context** — Concurrent runs can claim the same revision. [OCI registries may disable tag deletion](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#content-management).
- **Decision** — Serialise releases, reserve before publishing and update verified aliases in order, rolling last.
- **Rationale** — A retry can recognise completed writes without deleting tags or rebuilding. An old target cannot displace a current one.
- **Consequences** — A verified version alias may stand alone if the target becomes stale before rolling moves. [Recovery](design.md#interrupted-publication) records that outcome and keeps the previous comparison point. [FR-006](requirements.md#fr-006--release-identity) · [FR-007](requirements.md#fr-007--safe-promotion)
