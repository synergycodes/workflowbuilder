---
'@workflowbuilder/temporal': minor
---

**Breaking.** On new runs, when nodes with no path between them both declare an outcome, the run keeps the outcome of the node earliest in the definition, where it used to depend on the graph's shape and edge order. Put the node whose outcome should win first in `definition.nodes`.
