---
'@workflowbuilder/sdk': major
---

**Breaking.** `PaletteItem['outputSchema']` is typed as one of two shapes, so code that reads a definition's `outputSchema` no longer gets `properties` from `type === 'default'` alone. Check that `properties` is set before using it, for example `outputSchema?.type === 'default' && outputSchema.properties`. Definitions themselves need no change.
