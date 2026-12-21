# MagicMirror² Docker image design

One workflow builds, tests and publishes the [Target image](requirements.md#fr-001--rolling-base). See the [installation guide](../docker-installation.md) for digest selection and rollback.

## File responsibilities

Keep the event rules and job permissions in `.github/workflows/docker-image.yml`. Prefer standard GitHub Actions and Docker Buildx. Aim for two or three small helpers and roughly 200–350 lines of automation including YAML. This is a guide to maintainability. Keep checks readable and avoid hiding complexity in inline shell.

The Docker context contains only [the Dockerfile](../../docker/Dockerfile) and the generated `requirements.lock`. Mount the module at runtime. Keep installation, upgrades and rollback in the installation guide. Link to the shared [sign-in procedure](../pyicloud-setup.md#sign-in-and-renewal).

## Dependency and image contract

[Dependabot](../../.github/dependabot.yml) checks [requirements.txt](../../requirements.txt) weekly and proposes a PyiCloud update to `devl`. A pull request runs both native builds. Review the change and its [module checks](../architectural-decisions.md#ad-dep-001--pin-pyicloud-in-requirementstxt) before merging. Publication follows a separate promotion to `main`.

The `select` job accepts one `pyicloud[cli]==X.Y.Z` pin. It runs the workflow’s pinned `uv` once per attempt.

```sh
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.txt > "$RUNNER_TEMP/requirements.lock"
```

The job passes the compressed lock and its SHA-256 to both runners as job outputs. Each runner verifies the decoded bytes before building. The image keeps the lock at `/tmp/requirements.lock`. There is no lockfile to commit. A later run can resolve newer compatible indirect dependencies.

Build from `karsten13/magicmirror@<base-index-digest>`. Install the locked wheels with `--require-hashes --only-binary=:all:` into `/opt/pyicloud`. Put its `bin` first on `PATH` and restore the base service user. Inherit the entry point, command and working directory.

## Workflow entry points

| Event | Behaviour |
| --- | --- |
| Relevant pull request into `devl` or `main` | Validate the target on both platforms with read-only permissions. |
| Push to `main` changing the Dockerfile or root pin | Build and publish the target. |
| Push to `main` changing only the workflow, helpers, tests or mounted adapter | Validate only. |
| Tuesday at 03:17 UTC on `main` | Build and publish the target, even with unchanged inputs. |
| Manual dispatch on `devl` | Build and verify both platforms. Skip publication. |
| Manual dispatch on `main` | Build and publish the target. |

For a missed release, dispatch the workflow on `main` and re-enable the schedule if necessary.

## Build and test

Resolve the [rolling target](requirements.md#fr-001--rolling-base) once. Require Linux ARM64 and AMD64. Both native runners use the same commit, base digest and lock.

### Native checks

Build once on each architecture. Test the exported image as its service user with sample configuration and synthetic mounts.

- Confirm matching MagicMirror² versions across platforms and the pinned PyiCloud version.
- Check Python 3.11 or later from the virtual environment, dependency consistency, CLI help and import of the [mounted adapter](../../icloud_reminders.py) without signing in.
- Check the inherited service identity, groups and startup settings. The sample account map rejects writes and a session marker survives recreation.
- Check the Electron executable matches the architecture and the sample server returns HTTP 200 without restarting.

Stop on either platform's failure or mismatched versions. Each native job reports the versions, manifest digest and archive SHA-256. Validation ends after comparison. For publication, pass the two tested OCI images and their manifest digests through short-lived Actions artefacts from this run and attempt only.

Manual `devl` runs discard the images by default. With `retain_arm64` selected, the ARM64 job uploads its tested archive for one day. Treat it as public. Use it only after both jobs and the comparison pass. Verify the archive hash and native manifest against the same attempt, then delete the artefact after transfer. This creates no GHCR tag or multi-platform index.

## Publication

Keep `contents: read` by default and pin actions to reviewed commits. Serialise releases. Only the publisher in this repository on `main` receives `packages: write` via `GITHUB_TOKEN`. It never runs a candidate image or consumes pull request artefacts. Confirm the source commit is still the tip of `main` before the first write.

1. Use Docker login and Buildx tooling with a standard OCI copy tool where needed. Copy the two tested manifests unchanged to `ghcr.io/scottwalshnz/mm-with-pyicloud`. Assemble one index with [source links](#distribution) under the unique build tag. Never rebuild in the publisher.
2. With an empty Docker credential configuration, pull by index digest for each platform. Match both child digests to the tested pair. A single job can pull both without executing them.
3. Recheck the source commit against `main` and the upstream tag against the selected base. Update rolling only if both still match.
4. Report the versions, commit, base digest, tag, public index digest and outcome in the Actions summary. Use a successful run's index digest for installation.

### Image references

| Reference | Use |
| --- | --- |
| `wolfi-electron-v<M>-pyicloud-<P>-target-<run_id>-<run_attempt>` | Unique build tag using installed versions and GitHub run identifiers. Never reassign it. |
| `wolfi-electron` | The only moving tag for new builds. It follows verified targets. |
| `@sha256:<index-digest>` | Stable Compose selection for both platforms. |

Leave existing numbered releases, version aliases and the old `state` artefact in place. New runs neither consult nor update that artefact. No registry setup, visibility changes or `latest` tag.

## Failure and retry

Fix the cause and dispatch the workflow on the original branch. Rerun all jobs together. Reject missing or mixed attempts. An interrupted release may leave an unused public tag. Leave it alone. Failed checks prevent a rolling update. If the last write is uncertain, inspect the public digest before reporting the result. No retry changes an owner's pinned image.

## Distribution

Preserve inherited notices. Review new dependencies. Use upstream metadata to link to matching source, patches, configuration and build recipes in the image description. Rely on upstream hosting where available. Automatically copy only required material at risk of disappearing. Report missing notices, links or copies as warnings and continue. [AD-REL-002](architectural-decisions.md#ad-rel-002--reuse-upstream-metadata)

## Retention

Keep published images and required source copies in GHCR. Temporary build artefacts can expire after the run. Leave normal log retention unchanged. Keep the previous local image for [offline rollback](../docker-installation.md#upgrade-or-roll-back).
