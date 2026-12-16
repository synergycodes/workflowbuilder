---
'@workflowbuilder/sdk': patch
---

`save()` from `useWorkflowBuilderActions()` and the Save button wait for a save already running and then save the current canvas, instead of resolving `'alreadyStarted'` without saving it; saves requested during one save share one follow-up save. Do not call `save()` from `onDataSave`.
