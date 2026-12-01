---
'@workflowbuilder/sdk': major
---

**Breaking.** In read-only mode `setLayoutDirection`, `toggleLayoutDirection` and `openImport` from `useWorkflowBuilderActions()` do nothing, and the template selector, including the welcome one on an empty diagram, does not open. Leave read-only mode before changing the layout direction, importing or opening the templates.
