---
'@workflowbuilder/sdk': major
---

**Breaking.** `WorkflowBuilderNodeTemplateProps` (`WorkflowNodeTemplateProps` in 3.0.0) and the built-in node templates no longer take `isConnecting`, which they never read: remove it where you pass it.
