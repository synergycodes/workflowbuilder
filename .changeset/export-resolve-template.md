---
'@workflowbuilder/temporal': minor
---

`resolveTemplate(template, context)` is exported, so an executor can resolve `{{namespace.path}}` references against its `ExecutionContext` the same way the reference worker does. A reference that breaks the grammar (for example whitespace inside the braces) throws `template_malformed`, and one whose path does not exist as an own property throws `template_unresolved` unless it has a `?` or `default:` fallback; both are a `PermanentNodeExecutionError`.
