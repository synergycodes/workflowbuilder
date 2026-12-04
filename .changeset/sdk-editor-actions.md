---
'@workflowbuilder/sdk': minor
---

`useWorkflowBuilderActions()` gains `openTemplates`, `deleteSelection` (the whole selection, with the Delete key's confirmation and undo), `setLanguage`, `setWorkflowName`, and `cleanUp`, `saveAsPdf` and `publish`, which run what `EditorHeaderCleanUp`, `EditorHeaderSaveAsPdf` and `EditorHeaderPublish` supply; the modal openers now also work in a custom layout without the canvas. `deleteSelection`, `setWorkflowName` and `cleanUp` do nothing in read-only mode; `openSettings` is not guarded yet and still opens in read-only mode.
