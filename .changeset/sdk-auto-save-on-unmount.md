---
'@workflowbuilder/sdk': major
---

**Breaking.** `<WorkflowBuilder.Root>` saves unsaved changes when it unmounts, for example on a route change in a single-page app, as it does on tab close, so an app that discarded edits by unmounting the editor now gets them saved. The save is skipped while another save is still running, so edits made after that save started are not written. Pass `autoSave: false` in `integration` to keep saving manual.
