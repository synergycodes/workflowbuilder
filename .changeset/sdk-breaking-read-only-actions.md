---
'@workflowbuilder/sdk': major
---

**Breaking.** In read-only mode `setLayoutDirection`, `toggleLayoutDirection` and `openImport` from `useWorkflowBuilderActions()` do nothing, Import in the workflow menu is disabled, and the template selector, including the welcome one on an empty diagram, does not open. An Import window or template selector already open when read-only mode switches on stays open, and confirming it closes it without changing the diagram. Leave read-only mode before changing the layout direction, importing or opening the templates.
