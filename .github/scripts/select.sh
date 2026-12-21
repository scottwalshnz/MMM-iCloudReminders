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
    changed=$(git diff --name-only "$BEFORE" "$GITHUB_SHA" -- docker/Dockerfile docker/requirements.lock requirements.txt)
    if [[ -n $changed ]]; then release=true; fi ;;
  schedule:refs/heads/main|workflow_dispatch:refs/heads/main) release=true ;;
  *) exit 1 ;;
esac

# Both selections share this pin until the maintainer retires transition builds.
[[ $(<requirements.txt) == 'pyicloud[cli]==2026.11.2' ]] || { echo "Transition support requires PyiCloud 2026.11.2"; exit 1; }
base=karsten13/magicmirror
fixed=sha256:1de4dec6fd5e1f05bfcf77a60d78907510d7c0def51889c15f4966df627efb8e
case $SELECTION in
  target) ref=$base:wolfi-electron ;;
  transition)
    [[ $GITHUB_EVENT_NAME == workflow_dispatch ]] || exit 1
    ref=$base@$fixed ;;
  *) exit 1 ;;
esac

index=$RUNNER_TEMP/base.json
docker buildx imagetools inspect --raw "$ref" > "$index"
jq -e '[.manifests[].platform | select(.os=="linux" and (.architecture=="arm64" or .architecture=="amd64"))
        | .architecture] | sort == ["amd64","arm64"]' "$index"
digest=sha256:$(sha256sum "$index" | cut -d' ' -f1)
[[ $SELECTION == target || $digest == "$fixed" ]] || exit 1
printf 'base=%s@%s\nrelease=%s\nattempt=%s\n' "$base" "$digest" "$release" "$GITHUB_RUN_ATTEMPT" >> "$GITHUB_OUTPUT"
