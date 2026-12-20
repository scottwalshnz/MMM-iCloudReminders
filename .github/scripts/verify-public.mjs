// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { architectures, digest } from "./base.mjs"
import { checkLoaded, environmentProbe } from "./native-proof.mjs"
import { repository } from "./publication.mjs"
import { output } from "./release-context.mjs"

/** Return a manifest or blob from GHCR after verifying its saved content descriptor. */
function readContent(kind, descriptor) {
  assert.match(descriptor.digest, /^sha256:[0-9a-f]{64}$/)
  const bytes = execFileSync("oras", [kind, "fetch", "--output", "-", repository + "@" + descriptor.digest])
  assert.equal(bytes.length, descriptor.size)
  assert.equal(digest(bytes), descriptor.digest)
  return JSON.parse(bytes)
}

/** Run Docker without registry login and only against the anonymous pull job's configuration. */
function docker(args) {
  return execFileSync("docker", args, { encoding: "utf8" })
}

/** Pull the exact public index, verify the native image and run the offline adapter probe. */
function verify() {
  const arch = process.env.MM_ARCH
  assert.ok(architectures.includes(arch))
  assert.equal(process.arch, arch === "amd64" ? "x64" : arch)
  const spec = JSON.parse(process.env.MM_VERIFY_SPEC)
  const expected = Buffer.from(spec.indexBase64, "base64")
  assert.equal(digest(expected), spec.index)
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), spec.commit)
  assert.ok(process.env.DOCKER_CONFIG, "Anonymous pull requires an isolated Docker config")
  mkdirSync(process.env.DOCKER_CONFIG, { recursive: true })
  const ref = repository + "@" + spec.index
  const original = execFileSync("oras", ["manifest", "fetch", "--output", "-", ref])
  assert.deepEqual(original, expected, "Public index bytes differ from reservation")
  const { manifests } = JSON.parse(original)
  assert.deepEqual(manifests, [spec.reports.arm64.manifest, spec.reports.amd64.manifest])
  const chosen = spec.reports[arch].manifest
  const manifest = readContent("manifest", chosen)
  const config = readContent("blob", manifest.config)
  assert.equal(config.os, "linux")
  assert.equal(config.architecture, arch)
  const platform = "linux/" + arch
  docker(["pull", "--platform", platform, ref])
  const [image] = JSON.parse(docker(["image", "inspect", ref]))
  const container = docker([
    "create",
    "--pull=never",
    "--network",
    "none",
    "--platform",
    platform,
    "--mount",
    "type=bind,src=" + resolve("icloud_reminders.py") + ",dst=/probe/icloud_reminders.py,readonly",
    "--entrypoint",
    "python3",
    ref,
    "-EB",
    "-c",
    environmentProbe,
    spec.reports[arch].versions.pyicloud,
  ]).trim()
  try {
    if (image.Id === spec.index) {
      const [inspection] = JSON.parse(docker(["container", "inspect", container]))
      assert.equal(inspection.ImageManifestDescriptor.digest, chosen.digest)
      image.Id = chosen.digest
    }
    checkLoaded(image, { descriptor: chosen, config, configDigest: manifest.config.digest })
    const expectedVersions = spec.reports[arch].versions
    const actual = docker(["start", "-a", container]).trim()
    assert.equal(actual, expectedVersions.python + " " + expectedVersions.pyicloud)
  } finally {
    docker(["container", "rm", "-f", container])
  }
  output("verified_" + arch, { arch, index: spec.index, child: chosen.digest })
}

verify()
