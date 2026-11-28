# MMM-iCloudReminders system context

People who manage a list in Apple Reminders can glance at their mirror to see what still needs doing. MMM-iCloudReminders is a Magic Mirror module that provides a read-only view of one or more Reminders lists when it is stored in iCloud and sync is enabled for Reminders.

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
    module -->|Shows incomplete reminders| person
```

PyiCloud’s upstream maintainers develop the Python client library. The module project is responsible for integrating it and documenting how to install and configure it.
