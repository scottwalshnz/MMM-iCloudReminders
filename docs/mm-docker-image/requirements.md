# MagicMirror² Docker image requirements

These requirements cover the [proposed image](system-context.md) for Linux ARM64 and AMD64. The identifiers apply to the image.

## Transition Versions

### FR-000 — Transition Version

Manual transition builds use MagicMirror² 2.37.0 and `pyicloud[cli]==2026.11.2` on both platforms. Use `karsten13/magicmirror:wolfi-electron-v2.37.0` at this upstream index digest.

```text
sha256:1de4dec6fd5e1f05bfcf77a60d78907510d7c0def51889c15f4966df627efb8e
```

A transition release never moves the rolling alias or a version alias held by a target. After retirement, reject even forced transition builds and preserve previous releases.

## Target Version

### FR-001 — Rolling base

Resolve `karsten13/magicmirror:wolfi-electron` once for both builds. A digest change under the same tag counts as a change. Only a verified target that still matches upstream at promotion can move `wolfi-electron`.

### FR-002 — Independent client version

The [root requirement](../../requirements.txt) alone selects PyiCloud and its CLI. A base change leaves that pin intact. Regenerating the hashed lock with the recorded tool version must produce a clean diff. Retire transition builds before merging a new client pin into `main`. Review its lock and recheck list selection and reminder ordering under [module AD-DEP-001](../architectural-decisions.md#ad-dep-001--pin-pyicloud-to-2026112).

## When the workflow runs

### FR-003 — Events and recovery

Validate relevant pull requests read-only. Publish changed targets automatically on relevant merges to `main` and weekly checks. Manual runs support either active selection and a forced rebuild. A maintainer can rerun a missed check and re-enable a disabled schedule.

### FR-004 — Change detection

Compare the upstream index digest and hashes of the Dockerfile and dependency lock with the last successful release for the same selection. Build on first use, change or force. An unchanged routine check skips both builds and all writes. Changes to tests or the mounted adapter require [validation only](design.md#workflow-entry-points). Finish or abandon a pending publication before starting another, even with force.

## Image and release

### FR-005 — Native verification

Both platforms must pass the [native checks](design.md#native-checks) without signing in. Require the correct Electron binary and HTTP 200 from a stable sample server. A failed check on either platform prevents publication of the pair. Report the failed step and platform. A failed anonymous pull leaves the public revision available for recovery and moves no aliases or success records.

### FR-006 — Release identity

One public index in `ghcr.io/scottwalshnz/mm-with-pyicloud` serves exactly the two tested manifests anonymously. Each [permanent tag](design.md#image-references) identifies one index. Revisions start at `r1` per MagicMirror² and PyiCloud version pair. Retries keep their number. New builds never reuse a reserved number.

Each release record ties the index digest to the source commit, base digest, Python and PyiCloud versions, lock hash and tested platform digests. Earlier images remain available by digest. The only image aliases are the MagicMirror² version and rolling tags. Omit `latest`.

### FR-007 — Safe promotion

One publisher verifies anonymous image pulls on both platforms before moving eligible aliases, rolling last. Recovery must recognise completed writes, stop on conflicting digests and withhold rolling from a superseded target. A partial or abandoned release cannot advance the last successful comparison. Recovery must preserve permanent references.

## Operating constraints

### NFR-001 — Compatibility

Preserve the base user and group IDs, supplementary groups, entry point, command and working directory. With synthetic mounts the service must read the account map, be unable to change it and retain session data outside the web root across container recreation. `python3` must resolve to Python 3.11 or later with the locked client. Missing wheels and unknown hashes fail the build.

### NFR-002 — Trust and privacy

Keep the repository’s read-only workflow default. Only Publish and Promote on trusted `main` runs can write packages through `GITHUB_TOKEN`. Pin third-party actions to reviewed commit SHAs. Jobs running candidate images have no write access. Keep real accounts, sessions, credentials and personal configuration out of builds, logs and evidence. Treat all workflow artefacts as public.

### NFR-003 — Distribution

Preserve inherited licence notices. Reuse upstream metadata to [link to the exact source, patches, configuration and build recipes](design.md#distribution) for each applicable version. Publish the links alongside the image. Automatically archive only required files whose continued availability upstream is uncertain.

Review dependencies the image adds. Fix known gaps before release where practical. Report any remaining gaps as warnings and continue publication and promotion.

### NFR-004 — Operating budget

Target $0 with standard public-repository runners and GitHub Container Registry (GHCR). Revisit the budget if [storage and transfer pricing](https://docs.github.com/en/billing/concepts/product-billing/github-packages) changes.

| Assumption | Acceptance condition |
| --- | --- |
| [Hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) and [job limits](https://docs.github.com/en/actions/reference/limits) | Each job fits four CPUs, 16 GB RAM, 14 GB disk and six hours. |
| [Registry limits](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) | Each layer fits 10 GB and each upload finishes within ten minutes. |
| [Scheduling](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) | Delayed or dropped runs and a schedule disabled after 60 days of inactivity leave the last release usable. |

### NFR-005 — Retention

Keep permanent images, release records, abandoned revision numbers and any required source archives indefinitely. Retain temporary workflow artefacts for 14 days. Routine logs follow GitHub’s default retention period, currently 90 days. A published revision must be recoverable from GHCR after the build artefacts expire.
