---
'@workflowbuilder/sdk': major
---

**Breaking.** Unsaved changes are now saved when `<WorkflowBuilder.Root>` unmounts, for example on a route change in a single-page app; before, unmounting dropped them. An editor that unmounts to discard changes, such as one with a Cancel button, must set `autoSave: false` from mount. It is an automatic save like the one on tab close: `onDataSave` receives `{ isAutoSave: true }`, and it is skipped after a render crash and while another save is in progress.
