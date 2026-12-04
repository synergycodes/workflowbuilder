---
'@workflowbuilder/sdk': major
---

**Breaking.** A node definition's `outputSchema` is a JSON Schema per source handle, and the 3.0.0 shape (flat `properties`, `variants` keyed by name) is no longer read: such a node offers no variables, and the editor logs a `console.warn` naming its type. Every matching variant now applies, where 3.0.0 used only the first match. The [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema) shows the rewrite.
