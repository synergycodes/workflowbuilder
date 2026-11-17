---
'@workflowbuilder/sdk': minor
---

`onLoad` on `<WorkflowBuilder.Root>` runs once after the initial load with `{ isEmpty, loadFailed, actions }`, where `actions` is the same object as `useWorkflowBuilderActions()` and is safe to keep after the handler returns; the default opens the template selector for an empty diagram that loaded, and an app can replace it. The template selector no longer opens over a diagram that has just loaded. The "Saved data has been restored" snackbar shows only when the restored data has nodes, so a `name` alone no longer announces a restore next to the welcome selector.
