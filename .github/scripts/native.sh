#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
[[ $ATTEMPT == "$GITHUB_RUN_ATTEMPT" && $(dpkg --print-architecture) == "$ARCH" ]] || exit 1
work=$(mktemp -d)
image=mm-native:$ARCH
archive=$RUNNER_TEMP/image.tar
docker pull --platform "linux/$ARCH" "$BASE"
docker image inspect "$BASE" > "$work/base"
user=$(jq -er '.[0].Config.User | select(length>0)' "$work/base")
mkdir "$work/context"
cp docker/{Dockerfile,requirements.lock} "$work/context/"
docker buildx build --platform "linux/$ARCH" --provenance=false --sbom=false \
  --build-arg "MM_BASE=$BASE" --build-arg "MM_RUNTIME_USER=$user" \
  --output "type=docker,oci-mediatypes=true,name=$image,dest=$archive" "$work/context"

# Docker loads the compatibility view. Match it to the OCI manifest we publish.
child=$(tar -xOf "$archive" index.json | jq -er '.manifests | select(length==1) | .[0].digest')
[[ $child =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
tar -xOf "$archive" "blobs/sha256/${child#*:}" > "$work/manifest"
printf '%s  %s\n' "${child#*:}" "$work/manifest" | sha256sum -c -
config=$(jq -er '.config.digest' "$work/manifest")
tar -xOf "$archive" "blobs/sha256/${config#*:}" > "$work/config"
printf '%s  %s\n' "${config#*:}" "$work/config" | sha256sum -c -
tar -xOf "$archive" manifest.json | jq -e --slurpfile m "$work/manifest" '
  length==1 and ([.[0].Config, .[0].Layers[]] ==
    ([$m[0].config, $m[0].layers[]] | map("blobs/" + (.digest | sub(":";"/")))))'
docker load -i "$archive"
docker image inspect "$image" | jq -e --arg arch "$ARCH" --arg child "$child" --arg config "$config" \
  --slurpfile base "$work/base" --slurpfile built "$work/config" '
    .[0] | (.Id==$child or .Id==$config) and .Os=="linux" and .Architecture==$arch and
    .RootFS.Layers==$built[0].rootfs.diff_ids and
    (.Config | {User,Entrypoint,Cmd,WorkingDir})==($base[0][0].Config | {User,Entrypoint,Cmd,WorkingDir})'

# Both probes run with the inherited user, no external network and synthetic mounts.
identity=$(docker run --rm --network none --entrypoint id "$BASE")
[[ $(docker run --rm --network none --entrypoint id "$image") == "$identity" ]] || exit 1
owner=$(docker run --rm --network none --entrypoint sh "$image" -c 'echo "$(id -u):$(id -g)"')
mkdir -m 700 "$work/session"
echo '{"test":{"appleId":"test@example.invalid","cookieDirectory":"/var/lib/pyicloud"}}' > "$work/accounts"
chmod 600 "$work/accounts"
sudo chown "$owner" "$work/accounts" "$work/session"
mounts=(--network none --pull never -v "$PWD/icloud_reminders.py:/probe/adapter.py:ro"
  -v "$work/accounts:/accounts:ro" -e ICLOUD_REMINDERS_ACCOUNTS_FILE=/accounts -v "$work/session:/var/lib/pyicloud")
pin=$(<requirements.txt)
[[ $pin =~ ^pyicloud\[cli\]==([0-9.]+)$ ]] || exit 1
client=${BASH_REMATCH[1]}
docker run --rm -i "${mounts[@]}" --entrypoint python3 "$image" -EB - "$client" "$ARCH" > "$work/probe" <<'PY'
import json, os, runpy, subprocess, sys
from importlib.metadata import distribution, version
from pathlib import Path
assert sys.executable == "/opt/pyicloud/bin/python3" and sys.version_info >= (3, 11)
assert version("pyicloud") == sys.argv[1]
subprocess.run([sys.executable, "-m", "pip", "check"], check=True, stdout=sys.stderr)
subprocess.run(["icloud", "auth", "login", "--help"], check=True, stdout=subprocess.DEVNULL)
adapter = runpy.run_path("/probe/adapter.py")
errors = adapter["icloud_errors"]
errors.PyiCloudAPIResponseException, errors.PyiCloudException
assert adapter["AUTH_ERRORS"] and adapter["account_binding"]("test") == ("test@example.invalid", "/var/lib/pyicloud")
assert not os.access("/accounts", os.W_OK)
Path("/var/lib/pyicloud/marker").write_text("ok")
electron = Path("/opt/magic_mirror/node_modules/electron/dist/electron")
with electron.open("rb") as binary:
    header = binary.read(20)
assert os.access(electron, os.X_OK) and header[:6] == b"\x7fELF\x02\x01"
assert int.from_bytes(header[18:], "little") == {"arm64": 183, "amd64": 62}[sys.argv[2]]
try:
    assert distribution("pyicloud").read_text("licenses/LICENSE").strip()
except (AssertionError, AttributeError, OSError, UnicodeError):
    print("::warning::PyiCloud licence notice unavailable", file=sys.stderr)
print(json.dumps(dict(version=json.loads(Path("/opt/magic_mirror/package.json").read_text())["version"],
                      client=sys.argv[1], certifi=version("certifi"))))
PY

id=$(docker run -d "${mounts[@]}" -e MM_SCENARIO=server "$image")
trap 'docker rm -f "$id" >/dev/null' EXIT
docker exec "$id" grep -qx ok /var/lib/pyicloud/marker
http='import urllib.request; assert urllib.request.urlopen("http://127.0.0.1:8080/",timeout=3).status==200'
deadline=$((SECONDS+90))
until docker exec "$id" python3 -EB -c "$http" 2>/dev/null; do
  (( SECONDS < deadline )) || { echo "Sample server timed out"; exit 1; }
  sleep 1
done
sleep 30
docker exec "$id" python3 -EB -c "$http"
[[ $(docker inspect -f '{{.State.Running}}:{{.RestartCount}}' "$id") == true:0 ]] || exit 1

version=$(jq -er '.version' "$work/probe")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9a-zA-Z.-]+)?$ ]] || exit 1
[[ $SELECTION == target || $version == 2.37.0 ]] || { echo "Expected MagicMirror 2.37.0, got $version"; exit 1; }
recipe=$(jq -r '.[0].Config.Labels["org.opencontainers.image.revision"] // ""' "$work/base")
report=$(jq -c --arg child "$child" --arg recipe "$recipe" --arg attempt "$ATTEMPT" \
  --arg hash "$(sha256sum "$archive" | cut -d' ' -f1)" '. + {$child,$recipe,$attempt,$hash}' "$work/probe")
echo "$ARCH=$report" >> "$GITHUB_OUTPUT"
printf '%s %s verified MagicMirror² %s and PyiCloud %s. Manifest %s. Archive SHA-256 %s.\n' \
  "$SELECTION" "$ARCH" "$version" "$client" "$child" "$(jq -r .hash <<< "$report")" | tee -a "$GITHUB_STEP_SUMMARY"
