---
'@workflowbuilder/temporal': minor
---

`node_completed` carries `nextPort` when the executor returned one, and `node_failed` carries `nextPort: 'errorRoute'` when the node's `errorPolicy` is `'errorRoute'`, so a client can tell a taken edge from a pruned one. Events written by an earlier version carry neither.
