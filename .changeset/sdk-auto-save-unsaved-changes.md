---
'@workflowbuilder/sdk': major
---

**Breaking.** Automatic saves, after a change and on tab close, write only unsaved changes, so an integration no longer receives a save when an untouched editor closes. If your backend relied on that save, call `save()` from `useWorkflowBuilderActions()` where it needs one.
