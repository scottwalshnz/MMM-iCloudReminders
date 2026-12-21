#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
[[ $GITHUB_REPOSITORY == scottwalshnz/MMM-iCloudReminders && $GITHUB_REF == refs/heads/main ]] || exit 1
[[ $GITHUB_EVENT_NAME =~ ^(push|schedule|workflow_dispatch)$ ]] || exit 1
[[ $SELECTION == target || ($SELECTION == transition && $GITHUB_EVENT_NAME == workflow_dispatch) ]] || exit 1
repo=https://github.com/$GITHUB_REPOSITORY
image=ghcr.io/scottwalshnz/mm-with-pyicloud
cd "$RUNNER_TEMP"

# Check the tip before publication and again immediately before updating rolling.
check_main() {
  local tip
  tip=$(git ls-remote --exit-code "$repo.git" refs/heads/main)
  [[ ${tip%%[[:space:]]*} == "$GITHUB_SHA" ]] || exit 1
}

# Each matrix output identifies one tested archive from this exact attempt.
pair=$(jq -cen --argjson arm64 "$ARM" --argjson amd64 "$AMD" --arg attempt "$GITHUB_RUN_ATTEMPT" '
  {$arm64,$amd64} | select(.arm64.version==.amd64.version and .arm64.client==.amd64.client
    and .arm64.child!=.amd64.child and all(.[]; .attempt==$attempt and (.hash|test("^[a-f0-9]{64}$"))
    and (.child|test("^sha256:[a-f0-9]{64}$"))))')
for arch in arm64 amd64; do
  hash=$(jq -r ".$arch.hash" <<< "$pair")
  printf '%s  %s\n' "$hash" "image-$arch-$GITHUB_RUN_ATTEMPT/image.tar" | sha256sum -c -
done
version=$(jq -er '.version' <<< "$ARM")
client=$(jq -er '.client' <<< "$ARM")
tag=wolfi-electron-v$version-pyicloud-$client-$SELECTION-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT
check_main
printf '%s' "$GITHUB_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
unset GITHUB_TOKEN

recipe=$(jq -r 'select(.arm64.recipe==.amd64.recipe) | .arm64.recipe' <<< "$pair")
if [[ ! $recipe =~ ^[0-9a-f]{40}$ ]]; then
  echo "::warning::Using the matching base release recipes without an upstream revision"
  recipe=v$version
fi
links="Build: $repo/tree/$GITHUB_SHA/docker
MagicMirror: https://github.com/MagicMirrorOrg/MagicMirror/tree/v$version
Base: https://gitlab.com/khassel/magicmirror/-/tree/$recipe/build
PyiCloud: https://pypi.org/project/pyicloud/$client/#files
Certifi: https://pypi.org/project/certifi/$(jq -r .certifi <<< "$ARM")/#files"
if ! jq -er 'select(type=="array") | map(
    try (.url | select(type=="string" and test("^https://[^[:space:]]+$")) // "invalid") catch "invalid"
  ) | join("\n")' <<< "${COPIES:-[]}" > urls; then
  echo "::warning::Invalid required source settings"
  : > urls
fi
while IFS= read -r url; do
  [[ -n $url ]] || continue
  if [[ $url != invalid ]] && curl -gfsSL --proto '=https' --max-time 60 --max-filesize 10000000000 -o source -- "$url" && [[ -s source ]]; then
    copy=$image:source-$(sha256sum source | cut -d' ' -f1)
    # Only a successful listing and a definite miss justify a new copy.
    status=2
    if tags=$(oras repo tags "$image"); then
      status=0
      grep -Fxq "${copy##*:}" <<< "$tags" || status=$?
    fi
    if (( status == 0 )) || { (( status == 1 )) && oras push "$copy" source:application/octet-stream; }; then
      echo "Source copy: $copy" >> "$GITHUB_STEP_SUMMARY"
      if (( ${#links} + ${#copy} + 1 <= 512 )); then links+=$'\n'$copy
      else echo "::warning::See summary for source copy"; fi
      continue
    fi
  fi
  echo "::warning::Required source copy unavailable"
done < urls

children=()
for arch in arm64 amd64; do
  child=$(jq -r ".$arch.child" <<< "$pair")
  oras cp --from-oci-layout "image-$arch-$GITHUB_RUN_ATTEMPT/image.tar@$child" "$image"
  children+=("$image@$child")
done
docker buildx imagetools create -t "$image:$tag" --annotation "index:org.opencontainers.image.description=$links" \
  --annotation "index:org.opencontainers.image.source=$repo" "${children[@]}"

# Verify the public index and both pulls without using the publisher's credentials.
anonymous=$(mktemp -d)
echo '{"auths":{"ghcr.io":{}}}' > "$anonymous/config.json"
unset DOCKER_AUTH_CONFIG
DOCKER_CONFIG="$anonymous" oras manifest fetch -o public.json "$image:$tag"
jq -e --argjson pair "$pair" '
  .manifests | length==2 and (map(.platform.architecture)|sort)==["amd64","arm64"]
  and all(.[]; .platform.os=="linux" and .digest==$pair[.platform.architecture].child)' public.json
digest=sha256:$(sha256sum public.json | cut -d' ' -f1)
docker --config "$anonymous" pull --platform linux/arm64 "$image@$digest"
# The classic Docker store binds one local image ID to each index digest.
docker --config "$anonymous" image rm "$image@$digest"
docker --config "$anonymous" pull --platform linux/amd64 "$image@$digest"
if [[ $SELECTION == target ]]; then
  upstream=$(docker buildx imagetools inspect --raw karsten13/magicmirror:wolfi-electron | sha256sum)
  [[ $BASE == "karsten13/magicmirror@sha256:${upstream%% *}" ]] || exit 1
  check_main
  oras tag "$image@$digest" wolfi-electron || echo "::warning::Tag write uncertain, checking public digest"
  rolling=$(DOCKER_CONFIG="$anonymous" oras resolve "$image:wolfi-electron") || { echo "Rolling digest unknown"; exit 1; }
  echo "Observed rolling digest: $rolling"
  [[ $rolling == "$digest" ]] || exit 1
fi
printf 'Verified %s from %s using %s\n\n%s:%s\n\n%s@%s\n' \
  "$SELECTION" "$GITHUB_SHA" "$BASE" "$image" "$tag" "$image" "$digest" >> "$GITHUB_STEP_SUMMARY"
