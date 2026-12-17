### Title: Moving a waiting step's due time over HTTP

### Proposed by: Dawid Aksamski

### Date: 11.12.2026, 17.12.2026 (a past due time on a reject deadline, changedBy)

## Context

A decision step can carry a deadline, and the engine moves a waiting step's due time through `changeNodeDeadline` on `WorkflowEnginePort` (`packages/temporal/src/workflow/durable-pause.decision-log.md`, 03.11.2026 and 05.11.2026). A person or a system that works the step needs to give the decider more time, or less, or close the wait now. The engine checks the change against the wait; the backend has to say who may ask, which wait the change is for, and how each answer reaches the caller.

What the route accepts and answers is in the README, "Moving a due time". This log keeps the reasons. Tests are in `src/routes/deadline-change.test.ts` unless named otherwise.

## Decision

1. **A route of its own beside the decision route.** `POST /api/executions/:id/deadline-change`, body `{ nodeId, attempt, dueAt }`, in plain JSON like every other route of this backend. A change is not a decision: it records no outcome of its own, so it does not ride on the decision route's body. A time already past expires the wait at once, and the deadline's expiry completion then settles the step; decision 8 keeps that from standing in for a person's reject. Success answers `200 { executionId, nodeId, attempt, dueAt }` with the `dueAt` the engine stored, the same instant in UTC, so a caller reads back what will happen and not what it sent. Tests: `passes the change to the engine and answers 200 with the due time the engine stored`, `a due time $direction goes to the engine as sent and answers 200`.
2. **The body is strict.** An unknown key is refused, never dropped: a misspelt attribute must not be lost while the change still moves the due time. Each unknown key gets its own detail at its own path, where zod reports them as one issue on the object. Test: `400 validation_error at the key for $name`, for "an unknown attribute".
3. **`dueAt` names its zone.** A time without `Z` or an offset names a different instant for every reader, so the route refuses it before the engine is asked. The engine checks the time again, and its refusals of the time itself (`deadline_change_malformed`, `deadline_out_of_range`) answer the same `400 validation_error` at `dueAt`, so a caller meets one code for a time it cannot send. Tests: `400 validation_error at the key for $name`, for "a dueAt without a zone" and "a dueAt that is no time"; `the engine refusing the due time with %s answers 400 validation_error at dueAt`.
4. **Who may decide may move the due time.** The route asks the auth port for `executions:decide` with the row's `{ workflowId, tenantId, status }`, as the decision route does. The row is read before authorization so the port can scope by it, and a deny therefore wins over a missing row and reveals no id. Tests: `asserts executions:decide with the row attributes the port scopes by`, `a deny wins over a missing row, and the engine is never asked`.
5. **The decision route's order of checks.** Row, authorization, status, body, step in the run's snapshot, attempt, engine; each answers before the next. A terminal or `cancelling` run answers `409 execution_not_waiting` before the body is read, as for a decision; any other status goes to the engine, the arbiter, because the status write is best effort. Tests: `404 execution_not_found when the row is missing`, `409 execution_not_waiting on a %s run, before the body is read`, `404 node_not_found for a node the snapshot does not have`.
6. **`attempt` names the wait.** It is the step's `node_waiting` count, as on the decision route, so a change meant for one wait never moves another. A step that never started waiting answers `409 node_not_waiting`, and an `attempt` that is not the current one `409 deadline_attempt_mismatch` carrying the current attempt; neither asks the engine. The check is not atomic with delivery, because the engine keys its waits by step id alone `(follow-up: decision-attempt-in-engine)`. Tests: `409 node_not_waiting for a node that has not started waiting`, `409 deadline_attempt_mismatch carrying the current attempt, and the engine is never asked`, `409 deadline_attempt_mismatch for an attempt older than the current one`.
7. **The engine's answers, mapped once.** `node_not_waiting`, `deadline_missing` (the step waits without a deadline) and `deadline_already_resolved` (a decision or the deadline closed the wait) answer 409 under their own names. `run_not_found` answers `409 execution_not_waiting`, as on the decision route. `delivery_timeout` answers `503 deadline_change_delivery_timeout` with `Retry-After: 5`, and the message says to send the same due time again: the change may have landed, and the engine records a resend of the same time once. `deadline_for_unknown_node` is the route's own bug, since it checked the step against the snapshot, and surfaces as 500. Each code and its status are written once in `src/routes/deadline-change-refusals.ts`, with one entry per situation that answers it, through the same `refusalWriter` as the decision route's. Tests: `$engine answers $status $code`, `a delivery timeout asks for a retry in five seconds`, `an unknown node from the engine is the route's own bug and answers 500`; in `src/routes/deadline-change-refusals.test.ts`, `every code is answered in at least one situation`.

8. **A `reject` deadline refuses a time already past (17.12.2026).** Expiring at once would reject the run with `resolvedBy: 'timer'` on the word of whoever sent the change, and skip the reason the reject action may require. The route reads the policy from the step's `decisionRequest` in the snapshot, after the step check, and answers `400 validation_error` at `dueAt` with the detail code `due_time_past_rejects`; the engine knows no policy names, so the check stays here. A `route` deadline still takes a past time: its expiry path is the author's own branch, not a verdict. The comparison uses the backend's clock, so a time seconds ahead passes and expires moments later; the rule stops "reject now", not a short deadline. Tests: `400 validation_error at dueAt for a due time already past, and the engine is never asked`, `passes a due time still ahead to the engine`.

9. **The change names who asked for it (17.12.2026).** The route passes the caller's `subject` from the auth port to the engine as `changedBy`, and `node_deadline_changed` records it, so the run's log says who moved a due time. An anonymous caller (the allow-all port's) names no one. It is added before the first release, while the event's shape is still free to change. Test: `names the caller's subject as changedBy, and no one for an anonymous caller`.

## Rejected

- **A relative change ("ten minutes more").** A caller that does not hear back resends, and a relative change would then extend twice; an absolute time lands once.
- **An action of its own in the auth port.** Nothing yet tells a decider from someone who may only move the due time; a second action would be one more thing every port has to grant.
- **A JSON:API resource.** This backend's routes speak plain JSON, and one route in another dialect would need its own error and not-found handling.

## Known gaps

- The route re-reads the stored snapshot with today's `workflowSnapshotSchema`, as the decision route does; a stored snapshot that no longer parses answers 500 until it is migrated or the rule relaxed (`decision-request.decision-log.md`, decision 27 and "Known gaps").
- A body that is not JSON answers 500, as on every JSON route of this backend.

## Status

Accepted
