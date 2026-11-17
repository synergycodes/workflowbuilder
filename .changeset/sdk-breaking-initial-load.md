---
'@workflowbuilder/sdk': major
---

**Breaking.** The initial load changes in three ways. A `name` prop no longer counts as diagram data, so an empty diagram with only a name gets the welcome template selector; pass an `onLoad` that does not call `actions.openTemplates()` to keep it closed. Until the initial load finishes, auto-save waits and `save()` resolves `'error'` without sending data; save from `onLoad` or later. With `strategy: 'api'`, the `name`, `initialNodes`, `initialEdges` and `layoutDirection` props reach the store only after the load request settles, not at mount; read them from the store in `onLoad` or later.
