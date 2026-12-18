---
'@workflowbuilder/temporal': minor
---

A waiting result can carry a `deadline` (`afterMs` and the completion to apply on expiry): on new runs a timer named with the step's label closes the step when it passes with no verdict, `node_waiting` carries its `dueAt`, and a verdict sent after the expiry is refused with `verdict_after_deadline`. `TemporalWorkflowEngine.changeNodeDeadline` moves a waiting step's due time later, earlier or into the past through the `changeNodeDeadline` Update, and each accepted change emits `node_deadline_changed` with `dueAt`, `previousDueAt` and the optional `changedBy` the caller names. Upgrade the workers before the backend: a deadline accepted while a worker below this version runs the step never fires.
