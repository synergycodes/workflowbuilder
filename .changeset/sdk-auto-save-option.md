---
'@workflowbuilder/sdk': minor
---

`integration` accepts `autoSave?: boolean` with every strategy. `false` turns off the save after a change, the save on tab close and the save when `<WorkflowBuilder.Root>` unmounts, while the Save button and `actions.save()` still write.
