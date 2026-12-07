---
'@workflowbuilder/sdk': major
---

**Breaking.** The save after a change and the save on tab close run from `<WorkflowBuilder.Root>` instead of the Save button, as does the new save when the Root unmounts, so a custom layout without the editor header and an app that replaced the Save button now save automatically too. Pass `autoSave: false` in `integration` to keep saving manual.
