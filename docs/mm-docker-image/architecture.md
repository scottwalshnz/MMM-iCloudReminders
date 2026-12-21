# MagicMirror² Docker image architecture

One GitHub Actions workflow builds and tests the [image](system-context.md). GitHub Container Registry (GHCR) distributes it. The mirror owner selects a digest in Docker Compose.

## Components and ownership

```mermaid
flowchart LR
    inputs["Commit, base digest and lock"] --> arm["Build and test ARM64"]
    inputs --> amd["Build and test AMD64"]
    arm -->|Release on main| publish["Publish and check public pulls"]
    amd -->|Release on main| publish
    arm -.->|Optional on devl| trial["Temporary ARM64 download"]
    publish --> registry[("Public GHCR index")]
    registry -->|Owner selects digest| compose["Docker Compose"]
    mounts["Local module, configuration and private mounts"] --> compose
```

- **Workflow** resolves the [upstream base](design.md#build-and-test) and [Python dependencies](design.md#dependency-and-image-contract) once per attempt. Validation and release runs share the same build and tests.
- **Native runners** each build and test their platform without package write access. Pull requests and manual `devl` runs end after the version comparison.
- **Publisher** combines the tested manifests, checks anonymous access and updates the rolling tag only while the base and commit remain current. Standard GitHub and Docker tools handle artefacts, authentication and registry operations.
- **Mirror owner** pins the public index digest in the [Compose override](../docker-installation.md#install-the-module-and-image) and keeps the previous image locally. A new publication leaves the running mirror unchanged.

## Runtime boundary

The base supplies MagicMirror², Electron and Python. The [Node launcher](../../adapter-exchange.js) finds the isolated PyiCloud client through `python3` on `PATH`. The owner mounts the module and configuration, signs in locally and keeps the [account map read-only and session writable](../pyicloud-setup.md#with-docker-compose). Both private mounts stay outside the web root.

[Installation and rollback](../docker-installation.md) · [Design decisions](architectural-decisions.md)
