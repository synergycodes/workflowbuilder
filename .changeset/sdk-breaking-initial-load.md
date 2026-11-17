---
'@workflowbuilder/sdk': major
---

**Breaking.** The initial load changes in three ways. A `name` prop no longer counts as diagram data, so an empty diagram with only a name gets the welcome template selector; pass an `onLoad` that does not call `actions.openTemplates()` to keep it closed. Until the initial load finishes, auto-save waits and `save()` resolves `'error'` without sending data; save from `onLoad` or later. With `strategy: 'api'`, a successful load response replaces the `name`, `initialNodes`, `initialEdges` and `layoutDirection` props instead of being laid over them, so a field the response leaves out falls back to its default; the props apply only when the response has no body or the load fails. Return those fields from the load endpoint, or set them in `onLoad` with `setWorkflowName` and `setLayoutDirection`.
