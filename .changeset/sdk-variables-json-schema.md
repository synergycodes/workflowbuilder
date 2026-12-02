---
'@workflowbuilder/sdk': minor
---

A node's output variables can differ per source handle: `outputSchema` also takes a JSON Schema keyed by handle id in `bySourceHandle` and by handle type in `bySourceHandleType` (`settled` for every handle, `error` for handles whose id contains `error`, `success` for the rest). In a `variant` schema of this shape, `variants` is an array and every matching variant applies. A `$ref` into the same schema (`#/$defs/...`, `#/definitions/...`) is resolved when building suggestions. The flat `properties` shape from 3.0 keeps working and is deprecated: the editor logs one `console.warn` naming the node types that use it, and it will be removed in the next major release. See the [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema).
