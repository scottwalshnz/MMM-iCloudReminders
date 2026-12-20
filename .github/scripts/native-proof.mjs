// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { digest } from "./base.mjs"

/** Read the tested manifest and config from an exported OCI archive for the given architecture. */
export function describeArchive(archive, architecture) {
  /** Read the raw bytes of a named archive member without extracting layer files. */
  function read(path) {
    return execFileSync("tar", ["-xOf", archive, path])
  }

  /** Verify the referenced bytes and size and return the decoded member. */
  function blob(ref) {
    assert.match(ref.digest, /^sha256:[0-9a-f]{64}$/)
    const raw = read("blobs/sha256/" + ref.digest.slice(7))
    assert.equal(raw.length, ref.size)
    assert.equal(digest(raw), ref.digest)
    return JSON.parse(raw)
  }

  const { manifests } = JSON.parse(read("index.json"))
  assert.equal(manifests.length, 1, "Expected one tested manifest")
  const [child] = manifests
  assert.equal(child.mediaType, "application/vnd.oci.image.manifest.v1+json")
  const manifest = blob(child)
  const config = blob(manifest.config)
  assert.equal(config.os, "linux")
  assert.equal(config.architecture, architecture)
  assert.equal(config.rootfs.diff_ids.length, manifest.layers.length)
  if (child.platform) {
    assert.equal(child.platform.os, config.os)
    assert.equal(child.platform.architecture, architecture)
  }
  const descriptor = {
    mediaType: child.mediaType,
    digest: child.digest,
    size: child.size,
    platform: { os: "linux", architecture },
  }
  const paths = []
  let maxLayerBytes = 0
  for (const layer of manifest.layers) {
    assert.match(layer.digest, /^sha256:[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(layer.size) && layer.size > 0, "Invalid layer size")
    paths.push("blobs/sha256/" + layer.digest.slice(7))
    maxLayerBytes = Math.max(maxLayerBytes, layer.size)
  }
  const dockerManifest = JSON.parse(read("manifest.json"))
  assert.equal(dockerManifest.length, 1, "Expected one Docker compatibility manifest")
  assert.equal(dockerManifest[0].Config, "blobs/sha256/" + manifest.config.digest.slice(7))
  assert.deepEqual(dockerManifest[0].Layers, paths, "Docker and OCI layer paths differ")
  return { descriptor, config, configDigest: manifest.config.digest, configDescriptor: manifest.config, layers: manifest.layers, maxLayerBytes }
}

/** Require the loaded Docker image to match the verified exported config and ordered filesystem layers. */
export function checkLoaded(image, { descriptor, config, configDigest }) {
  assert.ok([configDigest, descriptor.digest].includes(image.Id), "Unexpected loaded image ID")
  assert.equal(image.Os, config.os)
  assert.equal(image.Architecture, config.architecture)
  assert.deepEqual(image.RootFS.Layers, config.rootfs.diff_ids)
  for (const key of ["User", "WorkingDir", "Entrypoint", "Cmd", "Env"]) {
    assert.deepEqual(image.Config[key] ?? null, config.config[key] ?? null, key)
  }
}

/** Return the common MagicMirror version or report the missing or mismatched platform result. */
export function compareVersions(selection, arm64, amd64) {
  assert.ok(selection === "target" || selection === "transition", "Unsupported image selection")
  assert.ok(arm64, "Missing MagicMirror version from ARM64")
  assert.ok(amd64, "Missing MagicMirror version from AMD64")
  assert.equal(arm64, amd64, "MagicMirror version mismatch: ARM64=" + arm64 + " AMD64=" + amd64)
  if (selection === "transition") {
    assert.equal(arm64, "2.37.0", "Transition must install MagicMirror 2.37.0")
  }
  return arm64
}

export const environmentProbe = [
  "import runpy, shutil, subprocess, sys",
  "from importlib.metadata import version",
  "assert sys.executable == '/opt/pyicloud/bin/python3' and sys.version_info >= (3, 11)",
  "assert version('pyicloud') == sys.argv[1]",
  "assert shutil.which('icloud') == '/opt/pyicloud/bin/icloud'",
  "subprocess.run([sys.executable, '-m', 'pip', 'check'], check=True, stdout=subprocess.DEVNULL)",
  "subprocess.run(['icloud', 'auth', 'login', '--help'], check=True, stdout=subprocess.DEVNULL)",
  "adapter = runpy.run_path('/probe/icloud_reminders.py')",
  "errors = adapter['icloud_errors']",
  "errors.PyiCloudAPIResponseException, errors.PyiCloudException",
  "assert adapter['AUTH_ERRORS']",
  "print(sys.version.split()[0], version('pyicloud'))",
].join("\n")
