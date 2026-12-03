---
'@workflowbuilder/sdk': major
---

**Breaking.** Actions from `useWorkflowBuilderActions()` do nothing once their `<WorkflowBuilder.Root>` unmounts, and `save()` then resolves `'error'` without sending data; in 3.0.0 they kept changing the editor store and saving. Call them only while their Root is mounted, and take new actions from the next Root mount.
