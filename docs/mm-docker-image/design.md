# MagicMirror² Docker image design

One workflow builds, tests and publishes both [supported versions](requirements.md#supported-versions). See the [installation guide](../docker-installation.md) for digest selection and rollback.

## File responsibilities

Keep the event rules and job permissions in `.github/workflows/docker-image.yml`. Prefer standard GitHub Actions and Docker Buildx. Aim for two or three small helpers and roughly 200–350 lines of automation including YAML. This is a guide to maintainability. Keep checks readable and avoid hiding complexity in inline shell.

Use [the Dockerfile](../../docker/Dockerfile) and [lock](../../docker/requirements.lock) as the only build inputs in the Docker context. Mount the module at runtime. Keep installation, sign-in, upgrades and rollback in the installation guide.

## Dependency and image contract

Regenerate the lock from [requirements.txt](../../requirements.txt) with the workflow's pinned `uv` version. Require a clean diff.

```sh
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.txt -o docker/requirements.lock
git diff --exit-code -- docker/requirements.lock
```

Build from `karsten13/magicmirror@<base-index-digest>`. Install the locked wheels with `--require-hashes --only-binary=:all:` into `/opt/pyicloud`. Put its `bin` first on `PATH` and restore the base service user. Inherit the entry point, command and working directory.

## Workflow entry points

| Event | Behaviour |
| --- | --- |
| Relevant pull request into `devl` or `main` | Validate the target on both platforms with read-only permissions. |
| Push to `main` changing the Dockerfile, lock or root pin | Build and publish the target. |
| Push to `main` changing only the workflow, helpers, tests or mounted adapter | Validate only. |
| Tuesday at 03:17 UTC on `main` | Build and publish the target, even with unchanged inputs. |
| Manual dispatch on `devl` | Build and verify `target` or `transition` on both platforms. Skip publication. |
| Manual dispatch on `main` | Build and publish the selected `target` or `transition`. |

A manual run always builds. Omit the `force` and setup options. For a missed run, dispatch the required version and re-enable the schedule if necessary.

## Build and test

Select the [fixed transition digest](requirements.md#fr-000--transition-version) or resolve the [rolling target](requirements.md#fr-001--rolling-base) once. Require Linux ARM64 and AMD64. Share the selection, commit, base digest and pin across a native runner matrix. Both versions use the same steps.

### Native checks

Build once on each architecture. Test the exported image as its service user with sample configuration and synthetic mounts.

- Confirm matching MagicMirror² versions across platforms and the pinned PyiCloud version. For transition require **2.37.0** and **2026.11.2**.
- Check Python 3.11 or later from the virtual environment, dependency consistency, CLI help and import of the [mounted adapter](../../icloud_reminders.py) without signing in.
- Check the inherited service identity, groups and startup settings. The sample account map rejects writes and a session marker survives recreation.
- Check the Electron executable matches the architecture and the sample server returns HTTP 200 without restarting.

Stop on either platform's failure or mismatched versions. Each native job reports the versions, manifest digest and archive SHA-256. Validation ends after comparison. For publication, pass the two tested OCI images and their manifest digests through short-lived Actions artefacts from this run and attempt only.

Manual `devl` runs discard the images by default. With `retain_arm64` selected, the ARM64 job uploads its tested archive for one day. Treat it as public. Use it only after both jobs and the comparison pass. Verify the archive hash and native manifest against the same attempt, then delete the artefact after transfer. This creates no GHCR tag or multi-platform index.

## Publication

Keep `contents: read` by default and pin actions to reviewed commits. Serialise releases. Only the publisher in this repository on `main` receives `packages: write` via `GITHUB_TOKEN`. It never runs a candidate image or consumes pull request artefacts. For either selection, confirm the source commit is still the tip of `main` before the first write.

1. Use Docker login and Buildx tooling with a standard OCI copy tool where needed. Copy the two tested manifests unchanged to `ghcr.io/scottwalshnz/mm-with-pyicloud`. Assemble one index with [source links](#distribution) under the unique build tag. Never rebuild in the publisher.
2. With an empty Docker credential configuration, pull by index digest for each platform. Match both child digests to the tested pair. A single job can pull both without executing them.
3. For a target, recheck the source commit against `main` and the upstream tag against the selected base. Update rolling only if both still match. A transition build finishes without changing any alias.
4. Report the selection, versions, commit, base digest, tag, public index digest and outcome in the Actions summary. Use a successful run's index digest for installation.

### Image references

| Reference | Use |
| --- | --- |
| `wolfi-electron-v<M>-pyicloud-<P>-<selection>-<run_id>-<run_attempt>` | Unique build tag using installed versions, selection and GitHub run identifiers. Never reassign it. |
| `wolfi-electron` | The only moving tag for new builds. It follows verified targets. |
| `@sha256:<index-digest>` | Stable Compose selection for both platforms. |

Leave existing numbered releases, version aliases and the old `state` artefact in place. New runs neither consult nor update that artefact. No registry setup, visibility changes or `latest` tag.

## Failure and retry

Fix the cause and dispatch the same selection on the original branch. Rerun all jobs together. Reject missing or mixed attempts. An interrupted release may leave an unused public tag. Leave it alone. Failed checks prevent a rolling update. If the last write is uncertain, inspect the public digest before reporting the result. No retry changes an owner's pinned image.

## Distribution

Preserve inherited notices. Review new dependencies. Use upstream metadata to link to matching source, patches, configuration and build recipes in the image description. Rely on upstream hosting where available. Automatically copy only required material at risk of disappearing. Report missing notices, links or copies as warnings and continue. [AD-REL-002](architectural-decisions.md#ad-rel-002--reuse-upstream-metadata)

## Retention

Keep published images and required source copies in GHCR. Temporary build artefacts can expire after the run. Leave normal log retention unchanged. Keep the previous local image for [offline rollback](../docker-installation.md#upgrade-or-roll-back).

**Transition support remains required.** Keep manual builds, the fixed base and client pin, the existing release and its digest. Only a separate maintainer decision can retire the transition option. If that happens, remove its selection and checks before changing the client pin. Preserve published digests.
