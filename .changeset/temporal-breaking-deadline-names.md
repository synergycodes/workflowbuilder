---
'@workflowbuilder/temporal': minor
---

**Breaking.** `ExecutionEventType` gains `node_deadline_changed` and `ResolveNodeRejection` gains `verdict_after_deadline`, so a map that names every event type or every rejection code stops compiling. Add both: store `node_deadline_changed` like any other node event, and answer `verdict_after_deadline` as a verdict sent after the step's deadline closed it.
