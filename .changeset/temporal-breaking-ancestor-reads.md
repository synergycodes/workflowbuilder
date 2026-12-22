---
'@workflowbuilder/temporal': minor
---

**Breaking.** On new runs a step reads the outputs of the steps that lead to it only: a template that names a step in a parallel branch fails with `template_unresolved`, and its optional forms give an empty text or the default. A custom executor finds no key for such a step in `context.nodeOutputs`, without an error. Read only from steps that lead to this one.
