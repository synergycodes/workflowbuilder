### Title: Durable pause, the Temporal side of the human-in-the-loop seam

### Proposed by: Piotr Błaszczyk

### Date: 08.09.2026 (pause), 21.09.2026 (outcome), 13.11.2026 (an abandoned wait), 19.11.2026 (a fatal failure keeps the wait, except one that yields to it)

Context: a node executor can return `{ waiting: true }`; the graph runner parks that
step on `ActivityRunnerPort.awaitResolution` and resumes with the completion the
verdict carries. This file records the decisions behind the Temporal side of the seam
(`run-workflow.ts`), so the code stays comment-light.

- **Workflow Update, not a signal.** A signal is fire-and-forget: a verdict delivered
  after a deadline auto-reject would get a 202 and vanish silently. An Update answers
  synchronously, so a late caller hears "already closed". It also lets the follow-ups
  (the decision endpoint's conflict answer, the verdict-vs-deadline race, the claim)
  sequence inside the workflow instead of keeping Postgres and Temporal consistent
  with no transaction between them.
- **Handler and state live inside the workflow function, not the factory closure.**
  `createRunWorkflow` runs once per module evaluation and returns one function. Per-run
  state beside the port would appear to work only because the sandbox re-evaluates the
  module per activation — an implementation detail, not a contract.
- **One wait-state map per node: idle (absent) → waiting → resolved.** The map is the wake-up
  condition for `condition()`, the validator's source of truth, and the
  first-write-wins record. A `resolved` entry never leaves: deleting it on consumption
  would let a second verdict in, so a duplicate is rejected synchronously with
  `verdict_already_delivered`. A `waiting` entry is removed when the wait rejects
  (cancellation), so a verdict arriving then gets `node_not_waiting`, not a false
  success. A node is scheduled at most once per run; if re-runnable nodes ever appear,
  key the map by attempt, deliberately.
- **Registering the handler unconditionally is additive.** Handler registration writes
  nothing to Event History, and a `condition()` awaited without a deadline creates no
  timer command. The 0.1.0 histories in `test/replay/`, recorded before the handler existed, pin this.
- **The `ReturnType<typeof defineUpdate<…>>` annotation.** `defineUpdate`'s return type
  (`UpdateDefinition`) lives in `@temporalio/common`, which this package does not
  declare as a dependency. Naming it in the emitted d.ts (TS2742) would break consumers
  under pnpm's strict layout. Anchoring the annotation to `defineUpdate` keeps the
  declaration inside `@temporalio/workflow`, which is declared. The alternative was
  adding `@temporalio/common` to `dependencies`.
- **The update validator guards engine integrity; domain validation stays out.** A
  non-`TemporalFailure` thrown from an update handler fails the workflow task, which
  retries and redelivers forever: one malformed verdict would wedge a parked run. A
  validator throw runs before acceptance instead — the update is rejected, the task is
  safe, nothing reaches history, and replay skips validators. Three invariants only:
  the update cannot kill the run, success means it landed on a waiting node, a verdict
  cannot do what an executor could not. Verdict meaning and authorship stay with the
  decision-endpoint and claim work.
- **The wait is registered before it is announced.** `parkUntilResolved` calls
  `awaitResolution` first, then emits `node_waiting` and writes the status. Both are
  activities, so a verdict sent on seeing either can never be ahead of the state the
  validator reads: `node_not_waiting` is a final answer, not a race to retry.
  Registration is state, not a command, so the committed parked history replays
  unchanged. The registered promise carries a no-op `catch`: abandoned when the
  announcement throws, its rejection on cancellation would otherwise fail the workflow
  task.
- **Known gap, accepted.** A `node_waiting` emit that fails after every retry leaves the
  `waiting` entry registered while the node fails through `errorPolicy`; a blind verdict
  for it would be accepted with no effect. A real outage fails the `node_failed` emit too
  and ends the run, so the gap needs the database to recover between two consecutive
  emits. Closed for new runs on 13.11.2026, below.
- **The client answers with results, not throws.** `resolveNode` addresses the update by
  name, bounds the RPC (`resolveTimeoutMs`), and maps the SDK's errors to `{ error: { code } }`
  with the codes declared once in the core's port; an unknown type is rethrown as a bug.
- **Names.** Update `resolveNode`, input `{ nodeId, resolution }`. The verdict content
  is opaque here: `resolution` is a `CompletedNodeExecution` passed to the parked node
  untouched. Giving it a domain shape belongs to the decision-contract work.
- **The outcome rides on the completion.** A resolution may carry
  `outcome: { value, resolvedBy }`; the runner records it on `execution_completed` and
  hands it to the store with the terminal status. It rides on the completion because the
  deadline that will one day decide builds its completion inside the workflow, with no
  backend to ask. The validator checks shape only (exactly `value` and `resolvedBy`, both non-blank
  strings); meaning is the backend's. No command added or moved: the histories replay
  unchanged. Green replay is not preserved meaning, though: a worker from before the
  outcome replays such a run without a determinism error and closes it `incomplete`, so
  workers are one-way from the first run that carried one (`replay-audit.md`, rule 10).
- **The completion shapes are restated in the seam.** `CompletedNodeExecution` now refers
  to a type from `@workflow-builder/types`, a package that is never published. Re-exported
  straight from the core, it pulled an import of that package into the type declarations
  this package ships, which no consumer could resolve. Typecheck did not notice: the
  workspace link resolves the name for the compiler, while the declaration bundler writes
  it out as it stands (the `paths` mapping in the package's tsconfig changed neither and
  was removed). The rule is reachability from an entry point, so the types that entry
  points reach are restated in `core-contract.ts`, and the pins in
  `test/core-contract.test.ts` compare field names and parameter lists as well, because
  plain assignability lets an optional field or parameter drift unnoticed.

## 13.11.2026: dropping a wait the runner abandons

`awaitResolution` returns a `ParkedNode`: the `resolution` and an `abandon` that drops the wait.
The runner calls it when a step's `node_waiting` write fails on every attempt, and at the run's
first fatal failure: on this date for every open wait, since 19.11.2026 only for a wait that
yields to it (next section). Only the event scheduler calls
it; the wave runner, which finishes runs recorded before 0.5.0, is frozen and never does.
The wait hook stays internal (11.12.2026): `ParkedNode` is not exported, since no consumer
implements `awaitResolution`, so this change ships without a breaking changeset.

- **Only a `waiting` entry is dropped.** `abandon` deletes the node's entry while it is still
  `waiting` and returns `true`. The validator then answers `node_not_waiting`, as after a
  cancelled wait, so a late verdict is refused before acceptance and leaves nothing in history.
  Tests: `drops a wait that still waits`, `answers false for a node that does not wait`.
- **A resolved entry is kept, and `abandon` returns `false`.** A verdict that landed before the
  runner handled the failure has been accepted, and its caller told so. Dropping it would accept
  a verdict and then lose it; the runner instead lets that step complete like a running one, with
  `node_completed`, and in a failing run nothing propagates from it. The kept entry also keeps
  `verdict_already_delivered` for a resend. Tests: `keeps a wait that already took its verdict`,
  and in the runner `a wait that yields but already took its resolution completes with it`.
- **`resolution` never settles after `true`.** `untilResolved` stays on its `condition()`, which
  the port allows. A later cancel rejects it, the runner already handles that rejection, and the
  `finally` finds no `waiting` entry to remove. Test, in the runner: `a wait that yields, on an adapter without abandon: the runner stops waiting, and a later rejection is handled`.
- **No patch.** The delete is state, not a command, and only the event scheduler calls it, behind
  the `wb-event-scheduler` gate ([event-scheduling.decision-log.md](../../../execution-core/event-scheduling.decision-log.md)).
- **The known gap above is closed for new runs.** When the `node_waiting` write fails, the runner
  abandons the wait before the step fails through `errorPolicy`, so a blind verdict is refused
  with `node_not_waiting` instead of being accepted with no effect. A verdict that landed while
  that write was still being retried makes `abandon` return `false`, and the step completes with
  it instead of failing; its log then has no `node_waiting` before its `node_completed` if the
  write never landed. Tests, in the runner: `a failed announcement fails the node through errorPolicy and abandons its wait`, `a failed announcement after the verdict landed completes the node with the verdict`.

## 19.11.2026: a fatal failure keeps the wait, except one that yields to it

A fatal failure beside a waiting step does not end its wait: the step still takes its verdict,
completes with `node_completed`, and the run fails after it. The failure is for whoever runs the
system to fix, the waiting task belongs to a person, and a verdict refused because something
else failed would leave that person with nothing to act on. Nothing changes on this side: the
entry stays `waiting` and the validator answers as before. Test:
`a fatal failure beside a parked gate: the gate still takes its verdict, then the run fails`.

- **A wait that yields to the failure is dropped.** A waiting result may carry
  `yieldsToFailure: true`, for a wait nobody acts on, such as one that only waits out a period:
  kept open, it would hold a failed run open for nothing. The runner calls `abandon` at the first
  fatal failure, the step gets no event after its `node_waiting`, and a late verdict meets
  `node_not_waiting`. Test: `a fatal failure beside a gate that yields: the wait is dropped, a late verdict meets node_not_waiting`.
- **A verdict after the run failed fails at the server**, as for any closed run. Test:
  `a verdict after the run failed is refused as for a closed run`.
- **A cancel still closes the run.** A cancel while a step waits in a failing run closes it
  `cancelled`, not `failed`. Test: `a cancel while the gate waits in a failing run closes the run cancelled`.
