---
'@workflowbuilder/sdk': minor
---

A node's output variables can differ per source handle: `outputSchema` keys a JSON Schema by handle id in `bySourceHandle` and by handle type in `bySourceHandleType` (`settled` for every handle, `error` for handles whose id contains `error`, `success` for the rest). In a `variant` schema, every matching variant applies. A `$ref` into the same schema (`#/$defs/...`, `#/definitions/...`) is resolved when building suggestions.
