# MagicMirror² Docker image system context

Mirror owners can use MMM-iCloudReminders without building a container or installing Python. The public image includes MagicMirror², Electron, Python and the PyiCloud client and CLI.

The [Target image](requirements.md#fr-001--rolling-base) follows the upstream Wolfi Electron image. Publishing a new build leaves installed mirrors on their chosen digest.

```mermaid
flowchart LR
    maintainer["Module maintainer"]
    upstream["Upstream projects"]
    owner["Mirror owner"]

    subgraph project["MagicMirror² image project"]
        distribution["Publishes MagicMirror² with PyiCloud"]
    end

    maintainer -->|Reviews dependency updates| distribution
    upstream -->|Supply software, metadata and notices| distribution
    distribution -->|Image, notices and source links| owner
    upstream -->|Versioned source| owner
```

The maintainer publishes [releases for Linux ARM64 and AMD64](architecture.md). The mirror owner chooses when to upgrade, installs the module, configures the lists and [signs in locally](../pyicloud-setup.md#sign-in-and-renewal). The account map and saved session stay on the mirror host.
