# MagicMirror² Docker image architecture

GitHub Actions builds the [image](system-context.md) and publishes it with source links to GitHub Container Registry (GHCR). Docker Compose runs it on the mirror host. Account data stays on the host.

## Components and ownership

```mermaid
flowchart TB
    repo["MMM-iCloudReminders repository"] -->|Workflow and build inputs| select
    upstream["Upstream projects"] -->|Base image, wheels and metadata| build

    subgraph actions["GitHub Actions"]
        select["Selector"] -->|One commit and base index| build["Native builds and tests<br/>ARM64 and AMD64"]
        build -->|Tested images and reports| publish["Publisher"]
        verify["Anonymous pull checks<br/>ARM64 and AMD64"] -->|Pull results| publish
    end

    publish -->|Public release| registry[("GHCR package")]
    registry -->|Versioned image| verify
    registry -->|Image for the host platform| compose

    subgraph host["Mirror host"]
        compose["Docker Compose"] -->|Starts| service["MagicMirror² with PyiCloud"]
        mounts["Module, configuration, account map and session"] -->|Mounted at runtime| service
    end
```

| Component | Responsibility |
| --- | --- |
| Selector | Applies the [event rules](design.md#workflow-entry-points). Validation uses the proposed commit. Release runs consult [history](design.md#publication-records) to skip, resume or build. |
| Native runners | Run the same [integration checks](design.md#native-checks) on both architectures. |
| Publisher | Publishes the tested pair with [source links](design.md#distribution). It alone has package write access. |
| Pull checks | Fresh native runners pull the image without credentials and report the observed digests. |
| Compose | Uses the mirror owner’s `MM_IMAGE` setting and mounts. Publishing alone leaves a running mirror unchanged. |

## From a change to a release

Three kinds of digest connect the upstream image to the consumer’s pull. [FR-006](requirements.md#fr-006--release-identity)

- The **upstream index digest** fixes the base for both builds. Each runner takes its own platform from that index.
- Each **tested platform digest** identifies a new image manifest. The publisher copies those exact bytes.
- The **published index digest** identifies the pair. Mirror owners can pin it even after an alias moves.

## Verification and promotion

The versioned image is public as soon as the publisher writes it. The [aliases](design.md#image-references) move only after both anonymous checks pass. A [transition build](requirements.md#fr-000--transition-version) cannot displace a target. Only a [current target](requirements.md#fr-001--rolling-base) can move rolling. A failed pull leaves the revision available for [recovery](design.md#interrupted-publication). [FR-005](requirements.md#fr-005--native-verification) · [FR-007](requirements.md#fr-007--safe-promotion)

## Runtime boundary

The base supplies MagicMirror², Electron and Python. The image puts the virtual environment first on `PATH`, so the [Node launcher](../../adapter-exchange.js) finds the [pinned client](requirements.md#fr-002--independent-client-version) through `python3`. [Module AD-INT-002](../architectural-decisions.md#ad-int-002--call-python-from-the-node-helper)

The owner mounts the module and configuration. The base service user needs a [read-only account map and writable session directory](../pyicloud-setup.md#with-docker-compose), both outside the web root. [NFR-001](requirements.md#nfr-001--compatibility)
