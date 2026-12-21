# MagicMirror² Docker image system context

Mirror owners can use MMM-iCloudReminders without building a container or installing Python. The public image includes MagicMirror², Electron, Python and the PyiCloud client and CLI.

The [Transition Version](requirements.md#fr-000--transition-version) keeps MagicMirror² 2.37.0 available on demand. The [target](requirements.md#fr-001--rolling-base) follows the upstream Wolfi Electron image. Publishing either version leaves installed mirrors on their chosen digest.

```mermaid
flowchart LR
    maintainer["Module maintainer"]
    upstream["Upstream projects"]
    owner["Mirror owner"]

    subgraph project["MagicMirror² image project"]
        distribution["Publishes MagicMirror² with PyiCloud"]
    end

    maintainer -->|Selects supported versions| distribution
    upstream -->|Supply software, metadata and notices| distribution
    distribution -->|Image, notices and source links| owner
    upstream -->|Versioned source| owner
```

The maintainer publishes [releases for Linux ARM64 and AMD64](architecture.md). The mirror owner chooses when to upgrade, installs the module, configures the lists and [signs in locally](../pyicloud-setup.md#sign-in-and-renewal). The account map and saved session stay on the mirror host.
