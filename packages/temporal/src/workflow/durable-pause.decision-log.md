### Title: Durable pause, the Temporal side of the human-in-the-loop seam

### Proposed by: Piotr Błaszczyk

### Date: 08.09.2026 (pause), 21.09.2026 (outcome), 03.11.2026 (deadline, due-time change), 05.11.2026 (a resend after a failed change write, superseded 17.12.2026), 13.11.2026 (an abandoned wait), 19.11.2026 (a fatal failure keeps the wait, except one that yields to it), 11.12.2026 (the deadline under the gate, one due-time change at a time per step, superseded 17.12.2026), 14.12.2026 (the server's 100-year timer cap), 17.12.2026 (the change handler does not wait for its event write)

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

## 03.11.2026: a deadline on a waiting step

A waiting result may carry `deadline: { afterMs, onExpiry }`. The workflow then keeps an
absolute `dueAtMs` (workflow time) in the step's wait state, puts it in `node_waiting` as
`dueAt`, and resolves the step with `onExpiry` when no verdict came by then
(`deadline-wait.ts`). Tests: `passes the executor deadline to awaitResolution`,
`puts dueAt from awaitResolution in the node_waiting payload`, and on a real Temporal server
`route: expires onto the expiry port with resolvedBy timer`,
`reject: the run completes with outcome rejected by timer`,
`a verdict before the deadline wins and the timer never fires`, `expires after a worker restart`,
`cancel during a pending deadline`, `two gates, two deadlines`.

- **No patch of its own** (11.12.2026; an earlier design read a `decision-deadline` patch per
  wait). Only an executor result that carries a deadline can start a timer, and only the event scheduler passes one to `awaitResolution`: the frozen wave runner, which
  finishes every run recorded before `wb-event-scheduler`, passes none, so such a run waits
  without a timer and `node_waiting` carries no `dueAt` (test:
  `a run recorded without the event scheduler ignores a deadline: the wait hook gets none, node_waiting carries no due time`).
  A run on the event scheduler was started by a release that has the Deadline, because both
  ship in the same release. The gate therefore guards the timer as it guards the scheduler.
  That holds only while they ship together: a scheduler released without the Deadline would
  record runs with the marker and no timer, and the Deadline would then need a patch of its own,
  read per wait. A rolling deploy cannot record a deadline into a run its workflow code ignores
  for the same reason: a worker without the Deadline cannot replay a run that carries the
  marker (`packages/temporal/README.md`, "Versioning and replay").
- **No timer without a deadline.** A step whose waiting result carries none waits exactly as
  before, with `condition()` and no timeout. Test: `a node without a deadline still starts no timer`.
- **A deadline the timer cannot hold fails the step before it waits.** `afterMs` must be a number
  from 0 to `MAX_DURATION_MS`, the protobuf Duration ceiling, since it comes from any executor and
  the server refuses a longer timer. Otherwise the step fails with `deadline_invalid` and emits no
  `node_waiting`. Test: `an afterMs %s fails the node before it parks`.
- **The server caps a timer at 100 years (14.12.2026).** A timer longer than 36500 days is
  recorded as `3153600000s` (seen on server 1.29.3, for a deadline and for a moved due time). When
  it fires the wait loop below finds the due time not yet reached and arms another timer, so the
  step still expires at `dueAt`. Both checks keep the protobuf ceiling. No test covers it.
- **The wait is a loop, and the state decides.** Each turn re-reads `dueAtMs` from the wait
  state: a state no longer `waiting` stops the loop, a due time already reached writes the
  expiry, and otherwise `condition()` waits for a verdict or a changed due time, at most until
  the due time. The return value of `condition()` decides nothing. An Update and the timer can
  land in one activation, and `condition()` then returns `false` with the verdict already
  accepted; writing the expiry on `false` would overwrite it. Expiry is written only after the
  state is read again and found still `waiting`. Re-reading `dueAtMs` is what lets a later
  Update move the due time. Tests: `expires when the due time is reached`,
  `never overwrites a verdict accepted in the same activation`, `re-arms on a moved due time`,
  and on a real server `a verdict and the timer in one workflow task: the verdict wins`,
  `verdict sent at the due instant`.
- **`condition(fn, 0)` is never called.** The SDK reads a zero timeout through a patch of its
  own, so a due time already reached resolves without a timer instead. Tests:
  `a due time already reached resolves without calling condition`,
  `afterMs 0 resolves at once without a timer`.
- **The timer carries the step's label.** Its Temporal summary is the step's label, clamped as an
  activity's is ([event-history-labels.md](../../event-history-labels.md)), so a timer in Event
  History names the step it closes. Test: `the deadline timer carries the step's label as its summary`.
- **A late verdict.** Expiry writes the same `resolved` state a verdict does, marked
  `byDeadline`, so a verdict after it gets `verdict_after_deadline`: a caller can tell the timer
  from another decider. Tests:
  `reads a node its deadline resolved as resolved after the deadline`,
  `a verdict after expiry is refused with verdict_after_deadline`.

## 03.11.2026: changing the due time while a step waits

A `changeNodeDeadline` Update, input `{ nodeId, dueAt }`, stores a new `dueAtMs` in the step's
wait state. The wait loop re-reads it on its next turn (`deadline-change-validation.ts`, and the
handler in `run-workflow.ts`). Through the client it is `engine.changeNodeDeadline`, which
answers with results, not throws, as `resolveNode` does. Tests: `an extension moves the expiry`,
`a shortening fires earlier`, `names the updates the client sends after the ones the sandbox handles`.

- **Absolute `dueAt` only.** A caller that does not hear back resends, and a timed-out Update
  can still land on the next worker. A relative "add ten minutes" would then extend twice; an
  absolute time lands once however often it is sent. It must name its zone (`Z` or an offset):
  a local time names a different instant for every reader. The handler answers, and records,
  the instant in UTC. Tests: `accepts an offset other than Z and a leap day`,
  `refuses a malformed input with deadline_change_malformed`.
- **The same time is a no-op once it is recorded.** The handler returns `{ dueAt }` with no
  event and no state change when the time is both the one in force and the last one recorded,
  so a resend after a lost answer is a success and the store does not see the change twice.
  Test: `the same dueAt twice yields one node_deadline_changed`.
- **A time in the past expires at once.** It is stored as it is; the loop finds it reached on
  its next turn and writes the expiry, so the run takes the expiry path. Refusing it would
  leave a caller who wants "expire now" with no way to say it. Tests:
  `accepts a later, an earlier, a past and the same due time`,
  `a shortening into the past expires at once`.
- **A new event type, not a second `node_waiting`.** The backend counts a step's `node_waiting`
  rows as its `attempt`; a second row would move the attempt and announce a wait that did not
  start. `node_deadline_changed` carries `{ dueAt, previousDueAt }` and goes through the run's
  sequenced emitter, so it is ordered with the run's other events. It writes no status: the
  step still waits. Test: `node_deadline_changed carries dueAt and previousDueAt`. From 17.12.2026 it
  also carries the change's optional `changedBy`, an opaque string the caller names, so the run's
  log says who moved the time. Test: `node_deadline_changed carries the changedBy the change names`.
- **The handler does not wait for the event write** (17.12.2026, below). It stores the due time,
  starts the `node_deadline_changed` write and answers. A write cancelled because the run was
  cancelled, or failed on every attempt, leaves the change in effect with no row in the store.
  Test: `a failed node_deadline_changed write still moves the due time`.
- **Refusal order.** Shape and date first (`deadline_change_malformed`), then unknown step
  (`deadline_for_unknown_node`), no wait state (`node_not_waiting`), resolved
  (`deadline_already_resolved`, by a verdict or by the timer), no due time (`deadline_missing`:
  a wait without a deadline), and last `deadline_out_of_range`, further ahead than the protobuf
  Duration ceiling (`MAX_DURATION_MS`). A closed run fails at the server, which the client answers
  `run_not_found`. Tests: `checks in the declared order`,
  `refuses a due time further ahead than Temporal allows with deadline_out_of_range`,
  `a change after expiry is refused with deadline_already_resolved`,
  `a node without a deadline refuses the change with deadline_missing`,
  `a change once the run has closed answers run_not_found`.
- **An Update and the timer in one workflow task.** The validator runs before the loop's turn, so
  the change wins and the timer is re-armed. The timer's own task, before the Update, resolves the
  step, and the change is refused. Tests: `a change and the timer in the same moment`,
  `a change and the timer in the same moment: the timer first`.
- **Optional on the port.** `changeNodeDeadline?` on `WorkflowEnginePort`: a required method
  would break every port an upstream user wrote. The Temporal engine always has it. Test:
  `states the same input, engine port, executor registry and completion shapes as the core`.
- **No patch of its own.** Every command the handler adds (the cancelled timer, the emit, the
  new timer) appears only in a history that holds the accepted Update, and no history recorded
  before this change holds one. Registering the handler adds nothing. `v0-deadline-changed`
  records the path, and every recorded set replays
  (`replays every history recorded before the current code`).

## 05.11.2026 and 11.12.2026: waiting for the change's write (superseded 17.12.2026)

The handler awaited the `node_deadline_changed` write, so a failed write failed the Update
(`delivery_timeout`), and a resend of the same time recorded the change. That needed a second
recorded time in the wait state (`announcedDueAtMs`), and from 11.12.2026 a queue of changes
per step with a second validation after each, because a resend let in while the first write
still retried recorded the change twice.

## 17.12.2026: the change handler does not wait for its event write

The reason for waiting did not hold: an emit nobody awaits does not surface as an unhandled
rejection, because the sequenced emitter attaches a `catch` to every write it returns. The
handler is now synchronous, like the verdict's: it stores the time, starts the write and
answers. The price is the audit trail under a failing store: a change whose write fails on
every attempt stays in effect and the store never sees it, and a resend of the same time is a
no-op. A synchronous handler cannot be interrupted by a cancel, so the client's mapping of a
cancelled or failed write to `run_not_found` and `delivery_timeout` went with the queue. No
release recorded the old handler, so no patch: only `v0-deadline-changed` was re-recorded.
Test: `a failed node_deadline_changed write still moves the due time`.

## 13.11.2026: dropping a wait the runner abandons

`awaitResolution` returns a `ParkedNode`: the `resolution` and an `abandon` that drops the wait.
The runner calls it when a step's `node_waiting` write fails on every attempt, and at the run's
first fatal failure: on this date for every open wait, since 19.11.2026 only for a wait that
yields to it (next section). Only the event scheduler calls
it; the wave runner, which finishes runs recorded before 0.5.0, is frozen and never does.
The wait hook stays internal (11.12.2026): `ParkedNode` is not exported, since no consumer
implements `awaitResolution`, so this change ships without a breaking changeset.

- **Only a `waiting` entry is dropped.** `abandon` deletes the node's entry while it is still
  `waiting` and returns `true`. Both validators then answer `node_not_waiting`, as after a
  cancelled wait, so a late verdict or due-time change is refused before acceptance and leaves
  nothing in history. The deadline loop finds no `waiting` state and returns, and `condition()`
  cancels its own timer on the way out: no command path of its own.
  Tests: `drops a wait that still waits`, `answers false for a node that does not wait`.
- **A resolved entry is kept, and `abandon` returns `false`.** A verdict or an expiry that landed
  before the runner handled the failure has been accepted, and its caller told so. Dropping it would accept
  a verdict and then lose it; the runner instead lets that step complete like a running one, with
  `node_completed`, and in a failing run nothing propagates from it. The kept entry also keeps
  `verdict_already_delivered` and `verdict_after_deadline` for a resend. Tests: `keeps a wait that already took its verdict`,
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
entry stays `waiting`, both validators answer as before, and its deadline still runs: the
`fatal-beside-park` recording cancels the timer only when the verdict comes. Test:
`a fatal failure beside a parked gate: the gate still takes Updates and its verdict, then the run fails`.

- **A wait that yields to the failure is dropped.** A waiting result may carry
  `yieldsToFailure: true`, for a wait nobody acts on, such as one that only waits out a period:
  kept open, it would hold a failed run open for nothing. The runner calls `abandon` at the first
  fatal failure, its deadline timer is cancelled with it, the step gets no event after its
  `node_waiting`, and a late verdict or due-time change meets `node_not_waiting`. Test:
  `a fatal failure beside a gate that yields: the wait and its deadline timer are dropped, late Updates meet node_not_waiting`.
- **A verdict after the run failed fails at the server**, as for any closed run. Test:
  `a verdict after the run failed is refused as for a closed run`.
- **A cancel still closes the run.** A cancel while a step waits in a failing run closes it
  `cancelled`, not `failed`. Test: `a cancel while the gate waits in a failing run closes the run cancelled`.
