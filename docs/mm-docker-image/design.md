# MagicMirror² Docker image design

One GitHub Actions workflow builds both platforms, publishes a versioned index directly to public GHCR and checks anonymous pulls before updating aliases. The [architecture](architecture.md) shows which jobs handle the images.

## File responsibilities

Paths are relative to the module repository. The workflow and Docker files below are proposed additions.

| File | Purpose |
| --- | --- |
| `.github/workflows/docker-image.yml` | Select inputs, run the native jobs and publish. Pin `uv` to one version and third-party actions to full commit SHAs. |
| [requirements.txt](../../requirements.txt) | Select PyiCloud and its CLI. This is the only direct pin. |
| `docker/requirements.lock` | Record exact versions, platform markers and wheel hashes. |
| `docker/Dockerfile` | Extend the selected base by digest and restore its service user. |
| [icloud_reminders.py](../../icloud_reminders.py) | Exercise the real adapter through a read-only test mount. Keep it out of the image. |
| [README](../../README.md) and `docs/docker-installation.md` | Document `MM_IMAGE`, the module mount, [local sign-in](../pyicloud-setup.md#sign-in-and-renewal), source links and rollback by digest. Skip the host Python installation. |

## Dependency and image contract

[Dependabot](../../.github/dependabot.yml) proposes root pin updates weekly against `devl`. Regenerate the lock using the workflow’s `uv` version and the [existing output file](https://docs.astral.sh/uv/pip/compile/). Require a clean diff in validation. Review transitive upgrades separately and apply the [client compatibility checks](requirements.md#fr-002--independent-client-version) when changing the pin.

```sh
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.txt -o docker/requirements.lock
git diff --exit-code -- docker/requirements.lock
```

1. Pass only the Dockerfile and lock from `docker/` as build context. Use `karsten13/magicmirror@<index-digest>`. Inspect the native child’s user and effective groups. Fail if the service identity is unknown.
2. As root, use the base’s Python 3.11 or later to run `python3 -m venv /opt/pyicloud`. Copy the lock to `/tmp/requirements.lock`. Install with `/opt/pyicloud/bin/python3 -m pip install --require-hashes --only-binary=:all: -r /tmp/requirements.lock`.
3. Prepend `/opt/pyicloud/bin` to the inherited `PATH`. Set `org.opencontainers.image.source` to the module repository URL. Restore the original user string and inherit the base entry point, command and working directory. [AD-IMG-002](architectural-decisions.md#ad-img-002--derive-the-lock-from-the-module-pin)

## Workflow entry points

| Event | Action |
| --- | --- |
| Relevant `pull_request` into `devl` or `main` | Validate the proposed target on both platforms. |
| `push` to `main` changing the Dockerfile, lock or pin | Check the target for release. |
| Changes only to the adapter, tests or workflow on `main` | Validate the target without publishing. |
| Weekly schedule on `main` | Check the target. Use Tuesday at 03:17 UTC (`17 3 * * 2`). |
| `workflow_dispatch` on `main` | Check the selected `target` or `transition`. Set `force` to rebuild unchanged inputs. |

Use the same paths for pull requests and pushes. For a missed run, dispatch with force off. Re-enable the [schedule](requirements.md#nfr-004--operating-budget) in Actions if necessary. [FR-003](requirements.md#fr-003--events-and-recovery)

## Selection and change detection

Validation builds both platforms without reading release history. For releases, use one [workflow concurrency group](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency) across both selections, with `queue: max` and no cancellation of running work.

1. Read [release history](#publication-records). If a publication is pending, [resume it](#interrupted-publication) for the same selection or report the other selection and stop. Force cannot replace a reservation.
2. Select the [fixed transition digest and pin](requirements.md#fr-000--transition-version) or resolve the [rolling tag](requirements.md#fr-001--rolling-base) once for both jobs. Require exactly one Linux ARM64 and one Linux AMD64 child. Reject a retired selection or mismatched transition pin.
3. Compare the index digest and SHA-256 hashes of the Dockerfile and lock with the last successful entry for this selection. Skip unchanged releases unless forced. Pass the same commit, pin, digests and child descriptors to both builds. [FR-004](requirements.md#fr-004--change-detection)

For example, when the rolling tag moves from A to B, both builds take B. A failure keeps A as the comparison point. A forced transition build has no effect on that comparison.

## Job contracts

Leave repository permissions unchanged. Set `contents: read` at workflow level. Restrict `GITHUB_TOKEN` package writes to the module repository’s `refs/heads/main`. Only Publish receives `packages: write` during [one-time registry setup](#publication-records). During releases, only Publish and Promote receive it. Publish uses `actions: read` to recover artefacts from a previous release run. Neither job runs a candidate image. Never reuse pull request artefacts in a release. [NFR-002](requirements.md#nfr-002--trust-and-privacy)

| Job | Input and result |
| --- | --- |
| Select | Check the lock and apply the event and selection rules. Return a skip, recovery instruction or shared build inputs. |
| Build and test | Run one matrix on `ubuntu-24.04-arm` and `ubuntu-24.04`. Each job tests its platform. Release jobs upload separate OCI layouts and reports. |
| Compare | Require the two native MagicMirror² versions to match. For transition require 2.37.0. Read-only validation ends here. |
| Publish | Match both reports to the selection and publish the exact tested manifests under one versioned index with [source links](#distribution). |
| Verify | On fresh runners using the same matrix, pull the public index anonymously and return the digests and results for each platform. |
| Promote | Match both results to the reservation, check freshness, update eligible aliases and record the outcome. |

Report the failed step and platform. Use synthetic test data only. Treat [Actions artefacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) and logs as public.

## Native checks

Export one OCI image per runner. Load that image locally, match its configuration and layers to the export and tie the report to its manifest digest. Run checks as the service user. [FR-005](requirements.md#fr-005--native-verification) · [NFR-001](requirements.md#nfr-001--compatibility)

| Check | Pass condition |
| --- | --- |
| Versions | Both jobs report the same installed MagicMirror² version and the pinned PyiCloud version. For transition, require MagicMirror² 2.37.0. |
| Environment | `command -v python3` gives `/opt/pyicloud/bin/python3`. Python is at least 3.11. `python3 -m pip check` and `icloud auth login --help` succeed. |
| Adapter | Import the mounted adapter with `python3 -B`. This evaluates `AUTH_ERRORS`. Also resolve `PyiCloudAPIResponseException` and `PyiCloudException` on `icloud_errors`, used only in error handlers. No Apple connection is needed. |
| Runtime | Compare `id`, configured user, entry point, command and working directory with the native base. All match. |
| Mounts | With [synthetic Compose mounts](../pyicloud-setup.md#with-docker-compose), `account_binding("test")` resolves a test alias. The account file rejects writes. A marker in the writable session directory survives container recreation. |
| Electron | The executable has execute permission and its ELF machine type matches the runner. |
| Startup | Set [`MM_SCENARIO=server`](https://gitlab.com/khassel/magicmirror/-/blob/master/build/entrypoint.sh) with sample configuration. From inside the container, require HTTP 200 from `http://127.0.0.1:8080/` within 90 seconds and again 30 seconds later. Require the same container and zero restarts. This checks server health only. |

## Distribution

Keep inherited licence notices. Review PyiCloud, its CLI and the dependencies they add when introducing or changing them. The mounted module retains its [GPL terms](../../LICENSE) and [template notice](../../LICENSES/MIT-Template.txt).

Use upstream release metadata to link to the matching source, patches, configuration and build recipes in the image description. Rely on normal upstream hosting. If a required file may disappear, automatically save a copy in GHCR and link to it. Fix known gaps where practical. Missing notices, unavailable links or failed source copies produce an Actions warning and leave publication and promotion unaffected. [AD-REL-002](architectural-decisions.md#ad-rel-002--reuse-upstream-metadata)

## Publication records

The owner authorises Codex to make only `ghcr.io/scottwalshnz/mm-with-pyicloud` public. This [visibility change](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility#configuring-visibility-of-packages-for-your-personal-account) is irreversible. Before switching, verify ownership, repository linkage and all package contents. Stop if these are unexpected or unverifiable. Apply the [distribution policy](requirements.md#nfr-003--distribution).

Use authenticated access to distinguish an unused name from an inaccessible package. For a new name, Publish creates only the empty history and links the package to the module repository. For an existing package, preserve its history. If already public, skip the switch. Confirm anonymous access before publishing images. Subsequent compliant releases need no further visibility approval.

The `state` tag holds one OCI artefact containing `state.json`. Its initial value is `{"releases":[],"pending":null}`. The publisher reserves a revision in `pending`. It finishes by appending the outcome to `releases` and clearing `pending` in one replacement. Preserve all prior entries. Stop on a missing, unreadable or unexpectedly changed history. [AD-REL-003](architectural-decisions.md#ad-rel-003--isolate-release-histories)

Each entry contains the selection, commit, input hashes, base and child digests, installed versions, run ID, check results, versioned tag, tested manifests and index digest. The reservation also records intended aliases and their previous digests or absence. A completed entry records the observed aliases and outcome.

### Image references

Let M and P be the installed MagicMirror² and PyiCloud versions. Take the next numeric revision R for that pair across both selections and all outcomes. Start at 1. For example, after an abandoned `wolfi-electron-v2.37.0-pyicloud-2026.11.2-r1`, the next build takes `r2`. A retry of an unfinished revision keeps its number.

| Image tag | Rule |
| --- | --- |
| `wolfi-electron-v<M>-pyicloud-<P>-r<R>` | Permanent. Never reassign. |
| `wolfi-electron-v<M>` | Update for M. Once a target has set it, transition builds leave it alone. |
| `wolfi-electron` | Current verified target only. Move last. |

## Publication order

1. **Reserve.** Confirm the source commit is current on `main` and the permanent tag is unused. Assemble the index from the two tested descriptors in ARM64, AMD64 order. Set `org.opencontainers.image.version` to the permanent tag and [the index description](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#adding-a-description-to-multi-arch-images) to the available source links. Hash the final bytes and save the reservation. Read it back.
2. **Publish.** Upload the exact tested manifests and index. Verify the returned digests. The permanent tag is public immediately.
3. **Verify.** Both anonymous jobs pull by index digest, check their selected child against the report and repeat the environment and adapter checks. A failure leaves the reservation and permanent tag in place.
4. **Promote.** Before moving each eligible alias, check the previous digest, current `main` commit and, for a target, that the upstream tag still points to the selected index. This last lookup can stop a stale release. It never supplies new build inputs. Read back each write, with rolling last.
5. **Finish.** Record `success` and clear the reservation in one history update. Only this selection’s comparison point changes. [FR-007](requirements.md#fr-007--safe-promotion)

## Interrupted publication

Read the registry before retrying any write. Keep matching objects. Stop if a tag points to anything except its expected previous or intended digest. Never delete a manifest to undo a tag. [AD-REL-004](architectural-decisions.md#ad-rel-004--allocate-revisions-under-one-writer)

| Where the run stopped | Next run |
| --- | --- |
| Before the index was published | Restore missing objects from the original run’s exact bytes. If unavailable, record `abandoned` and use a new revision for the next build. |
| After publication, before promotion | Verify the reserved digests, repeat anonymous checks and finish missing alias writes if still current. |
| After the target version alias moved, before rolling | Recheck freshness before moving rolling. If superseded, retain the verified version alias and record `version-only`. |
| After all intended aliases moved | Confirm the index and aliases. Finish the success entry once, even if upstream has since moved. |

If superseded before any alias changed, record `abandoned`. Both `abandoned` and `version-only` clear the reservation and preserve the previous success. A transition with no eligible alias completes after both public checks.

## Retention

Keep [permanent releases and any source archives](requirements.md#nfr-005--retention) in GHCR and their source revisions in Git. Set [`retention-days: 14`](https://docs.github.com/en/actions/tutorials/store-and-share-data#configuring-a-custom-artifact-retention-period) on temporary artefact uploads. Leave log retention at GitHub’s default to avoid shortening retention for other workflows.

To retire transition builds, finish any reservation and remove the dispatch choice before merging a different client pin. Existing digests remain usable.
