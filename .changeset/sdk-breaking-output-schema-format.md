---
'@workflowbuilder/sdk': major
---

**Breaking.** A node definition's `outputSchema` is a JSON Schema per source handle, and the flat `properties` shape that 3.0.0 read is no longer read: a node that still has it offers no variables in the variable picker, and the editor logs one `console.warn` naming the node types, ending with `(migration: node-output-schema)`. Rewrite each as `outputSchema: { type: 'default', bySourceHandleType: { settled: { type: 'object', properties } } }`, with `title` instead of `label` and nested `properties` instead of keys with dots. In a `variant` schema, `variants` becomes an array and `variantRule: { dataPropertyName, dataPropertyValue }` becomes `variantRule: { onlyIfPropertyNameEquals: { path, value } }`. See the [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema).
