---
'@workflowbuilder/sdk': major
---

**Breaking.** Auto-save, the save after a change and the save on tab close, runs from `<WorkflowBuilder.Root>` instead of the Save button, so a custom layout without the editor header and an app that replaced the Save button now save automatically too. Pass `autoSave: false` in `integration` to keep saving manual.
