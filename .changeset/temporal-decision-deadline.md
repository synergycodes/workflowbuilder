---
'@workflowbuilder/temporal': minor
---

A waiting result can carry a `deadline` (`afterMs` and the completion to apply on expiry): on new runs a timer named with the step's label closes the step when it passes with no verdict, `node_waiting` carries its `dueAt`, and a verdict sent after the expiry is refused with `verdict_after_deadline`. `TemporalWorkflowEngine.changeNodeDeadline` moves a waiting step's due time later, earlier or into the past through the `changeNodeDeadline` Update, and each accepted change emits `node_deadline_changed` with `dueAt`, `previousDueAt` and the optional `changedBy` the caller names, a new `ExecutionEventType` that the `ExecutionStore` receives like the others.
