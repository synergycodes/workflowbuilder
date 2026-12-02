---
'@workflowbuilder/sdk': patch
---

Unsaved changes are no longer lost when `<WorkflowBuilder.Root>` unmounts, for example on a route change in a single-page app. They are saved like on tab close: `onDataSave` receives `{ isAutoSave: true }`, nothing is written with `autoSave: false`, and the save is skipped after a render crash and while another save is in progress.
