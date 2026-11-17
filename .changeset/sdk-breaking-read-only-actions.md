---
'@workflowbuilder/sdk': major
---

**Breaking.** In read-only mode `setLayoutDirection` and `toggleLayoutDirection` from `useWorkflowBuilderActions()` do nothing, and the template selector, including the welcome one on an empty diagram, does not open. Leave read-only mode before changing the layout direction or opening the templates.
