---
'@workflowbuilder/sdk': minor
---

New `useNodeVariables(nodeId, options)` returns the variables a node's controls can reference, the global ones and every ancestor's outputs, filtered by type. `getNodeVariablesSuggestions({ nodeId, sourceHandle })` returns the suggestions one source handle of a node offers, outside React, and `getNodeAncestors(nodeId, edges)` lists every upstream source and handle pair, nearest first.
