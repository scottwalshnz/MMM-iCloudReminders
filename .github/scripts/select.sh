#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail

release=false
if [[ $GITHUB_EVENT_NAME != pull_request ]]; then
  [[ $GITHUB_REPOSITORY == scottwalshnz/MMM-iCloudReminders ]] || exit 1
fi
case $GITHUB_EVENT_NAME:$GITHUB_REF in
  pull_request:*|workflow_dispatch:refs/heads/devl) ;;
  push:refs/heads/main)
    # A missing comparison commit must fail, never imply a release.
    changed=$(git diff --name-only "$BEFORE" "$GITHUB_SHA" -- docker/Dockerfile requirements.txt)
    if [[ -n $changed ]]; then release=true; fi ;;
  schedule:refs/heads/main|workflow_dispatch:refs/heads/main) release=true ;;
  *) exit 1 ;;
esac

# Accept one exact CLI pin before letting uv read the dependency file.
pin=$(<requirements.txt)
[[ $pin =~ ^pyicloud\[cli\]==([0-9]+\.[0-9]+\.[0-9]+)$ ]] || { echo "Expected pyicloud[cli]==X.Y.Z"; exit 1; }
client=${BASH_REMATCH[1]}
lock=$RUNNER_TEMP/requirements.lock
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.txt > "$lock"
[[ -s $lock ]] || exit 1
# Pass the same bytes to both jobs without retaining a validation artefact.
payload=$(gzip -nc "$lock" | base64 | tr -d '\n')
hash=$(sha256sum "$lock" | cut -d' ' -f1)
printf 'client=%s\nlock=%s\nlock_sha=%s\n' "$client" "$payload" "$hash" >> "$GITHUB_OUTPUT"
printf 'PyiCloud %s. Lock SHA-256 %s.\n' "$client" "$hash" | tee -a "$GITHUB_STEP_SUMMARY"

base=karsten13/magicmirror
index=$RUNNER_TEMP/base.json
docker buildx imagetools inspect --raw "$base:wolfi-electron" > "$index"
jq -e '[.manifests[].platform | select(.os=="linux" and (.architecture=="arm64" or .architecture=="amd64"))
        | .architecture] | sort == ["amd64","arm64"]' "$index"
digest=sha256:$(sha256sum "$index" | cut -d' ' -f1)
printf 'base=%s@%s\nrelease=%s\nattempt=%s\n' "$base" "$digest" "$release" "$GITHUB_RUN_ATTEMPT" >> "$GITHUB_OUTPUT"
