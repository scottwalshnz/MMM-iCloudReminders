# MMM-iCloudReminders system context

People who manage a list in Apple Reminders can glance at their mirror to see what still needs doing. MMM-iCloudReminders is a MagicMirror² module that shows a read-only view of one or more lists synced through iCloud.

```mermaid
flowchart TB
    person["Reminders user"]
    app["Apple Reminders"]
    cloud["iCloud"]
    subgraph mirror["MagicMirror²"]
        module["MMM-iCloudReminders"]
    end

    person -->|Adds or completes reminders| app
    app -->|Syncs list changes| cloud
    module -->|Requests list via PyiCloud| cloud
    cloud -->|Returns reminders| module
    module -->|Shows incomplete reminders by default| person
```

PyiCloud’s upstream maintainers develop the Python client library. The module project is responsible for integrating it and documenting how to install and configure it.
