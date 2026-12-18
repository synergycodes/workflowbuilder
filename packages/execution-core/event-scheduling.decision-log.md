### Title: Event scheduling for the graph runner

### Proposed by: Kuba Skibiński (scheduler), Dawid Aksamski (gate)

### Date: 13.11.2026, 19.11.2026 (waits outlive a fatal failure, except one that yields to it), 10.12.2026 (behind the `wb-event-scheduler` gate)

## Context

Up to `@workflowbuilder/temporal` 0.4.0, `runGraph` ran the graph in waves ([topological-scheduling.decision-log.md](./topological-scheduling.decision-log.md)): the steps that were ready started together, the runner awaited all of them with `Promise.all`, and only then worked out the next wave. That log rejected per-completion scheduling: harder to test deterministically, and a change to event order with nothing to gain at the time.

The durable pause gave the wave something to lose. A step that waits for a person holds its whole wave open, possibly for days, and the Temporal README listed the consequences as deliberate limitations: a parallel branch whose inputs are ready waits for the verdict, a waiting step in a deeper wave appears only once the earlier waves resolve, and a fatal failure beside a parked step cannot close the run until the verdict arrives. A branch that finished in a second cannot continue until a person acts somewhere else in the graph.

## Decision

A new run starts each step as soon as it is ready and handles completions one at a time, in the order they arrive. A run recorded before this change finishes in waves ("Behind a gate"). For new runs this reverses the rejection of per-completion scheduling in the topological-scheduling log.

- A step is ready when all its incoming edges are resolved and at least one is live (`propagate`, `isEdgeLive` over `isPortRouted`, unchanged). It starts at once.
- Handling a completion resolves its outgoing edges, emits the `node_skipped` events that follow (breadth-first from the completed step, as before) and then starts the steps it made ready.
- The run ends when no step is running and none is parked. The closing checks are the old ones in the old order: fatal failure, stall, dead ends, completed.
- A step reads the outputs of its **ancestors** only: the steps from which a path of edges leads to it, through any kind of edge. Its `nodeOutputs` is filled in `definition.nodes` order, not completion order; `visibleNodeIds` stays `Object.keys(nodeOutputs)`, so integer-like ids still come first.
- With several declared outcomes, an ancestor's outranks its descendants', as under the wave, where on one path the earlier step always declared first. Between steps with no path between them the run keeps the one of the step earliest in `definition.nodes`. The `deadEnds` of `execution_incomplete` are listed in that order too. Completion order would depend on timing.
- The advisory status is unchanged: `waiting` while at least one step is parked, `running` otherwise. A branch working beside a parked step leaves it `waiting`.
- A cancel is unchanged: it rejects the run from whichever step it reaches first.

Tests: `a step reads its ancestors only`, `diamond A→{B,C}→D — concurrent siblings record their ancestors, not each other`, `visible outputs follow definition order`, `outcomes of a step and its successor: the step's is the run's, though the successor is earlier in definition.nodes`, `two outcomes from parallel steps: the step earliest in definition.nodes names the run's, not the first to complete`, `dead ends are reported in definition order`, `a branch beside a parked step continues before the verdict` (the statuses), `a join behind a parked step and a finished sibling starts only after the verdict`, `a stall beside a parked step is reported only after the verdict`; in `packages/temporal/test/parallel-branches.test.ts`, `cancel while a gate is parked and a branch runs`.

### A fatal failure

1. A failure counts from the moment the runner handles it. Completions are handled in the order they arrive, so a step made ready by an earlier completion still starts. After the first fatal failure nothing new starts.
2. Steps already running finish, including one whose `node_started` write has not landed yet. Their `node_completed` or `node_failed` is emitted, nothing propagates from them, and their successors get no `node_skipped`: never reached is not skipped. An earlier draft did not execute a step that was not scheduled yet; that made the committed `fail-policy` replay scenario depend on timing, because event writes are serialized and the sibling's `node_started` write races the failure.
3. Parked waits stay open (19.11.2026; until then they were abandoned at once, see "Alternative Options Considered"). A waiting step still takes its verdict; it completes with its `node_completed`, and nothing propagates from it. The run fails once the last of them completes, so a person's task in a parallel branch is never taken away by a failure elsewhere: the failure is a problem for whoever runs the system, the task is the person's. A wait that is still being announced when the failure lands counts the same way, and keeps the run `waiting` until its step completes. A `node_waiting` write that fails on every attempt drops the wait and fails the step as in a run that does not fail (difference 8).
4. A wait whose waiting result carries `yieldsToFailure: true` is the exception (19.11.2026). One nobody acts on, such as a step that only waits out a period, would just hold a failed run open. The runner abandons it at the first fatal failure (`ParkedNode.abandon`) and stops waiting for it. It gets no event after its `node_waiting`, and a later verdict is refused with `node_not_waiting`. A wait whose `abandon` answers `false` already took its resolution and completes with it. A failure that lands while such a wait is being announced drops it the same way, and a `node_waiting` write that then fails is swallowed.
5. A step that returns a waiting result after the first fatal failure is not parked: `awaitResolution` is not called and no `node_waiting` is emitted, so the receiver is not told about a task in a run that is already failing. The step gets no event after its `node_started`.
6. `execution_failed` is the last event of the run.
7. The run's error is the first fatal failure the runner handled. A later one is logged as `node_failed` only.

Tests: `a fatal failure: nothing new starts, running steps finish and are logged`, `a step already started when the failure lands runs to its end`, `a failing event write rejects the run once`, `a failing skip emit in a failing run still ends with execution_failed last`, `a fatal failure beside a parked step: the step still takes its verdict, then the run fails`, `two waits in a failing run: the run fails only once the last takes its verdict`, `a step that returns waiting after the failure is not parked`, `a failure that lands while node_waiting is being announced leaves the wait open`, `a node_waiting write that fails in a failing run after the verdict landed completes the node with it`, `a node_waiting write that fails in a failing run fails the step and drops its wait`, `a wait that yields to a failure is dropped at once and the run fails without it`, `a wait that yields is dropped while one that does not still takes its verdict`, `a wait that yields but already took its resolution completes with it`, `a wait that yields, on an adapter without abandon: the runner stops waiting, and a later rejection is handled`, `a failure that lands while a wait that yields is being announced drops it`, `a failure that lands while a wait that yields but already resolved is being announced: it completes with that`, `a node_waiting write that fails after a wait that yields was dropped is swallowed`. On a real Temporal server, in `packages/temporal/test/parallel-branches.test.ts`: `a fatal failure beside a parked gate: the gate still takes its verdict, then the run fails`, `a fatal failure beside a gate that yields: the wait is dropped, a late verdict meets node_not_waiting`, `a cancel while the gate waits in a failing run closes the run cancelled`, `a verdict after the run failed is refused as for a closed run`.

### Timing in a run that fails

Starting nothing new after the first fatal failure lets timing decide two things in a run that fails: which fatal failure is reported, and how far the other branches got. Example: `start → A` and `start → b1 → b2`, where A and b2 both fail. If b1 completes before A fails, b2 runs and may fail first or second; if A fails first, b2 never starts. In the same way timing decides whether a step parks at all. Whether the run fails does not depend on timing. This is accepted. On replay Temporal reproduces the recorded order, so a recorded run stays deterministic. Tests: `a step already started when the failure lands runs to its end`, `two fatal failures: the first processed names the run's error, even when a step declared earlier fails later`, `a step that returns waiting after the failure is not parked`, (determinism) `a fatal failure beside a sibling — the tail is stable for a fixed order of settling`.

In a run that does not fail, timing decides what it decided inside a wave: the order of events of parallel branches and how often the advisory status flips between `waiting` and `running`. It does not decide which steps run, what they read, why a step is skipped, or how the run ends, except at a step whose `node_waiting` write failed on every attempt: a verdict that landed while the write was retried routes the run on, otherwise the step fails through its error policy (difference 8).

### Differences from the wave runner

Everything a flow's author can observe that changes on a new run. Tests are in `src/graph-runner.test.ts` unless marked (determinism) for `src/graph-runner.replay-determinism.test.ts`.

1. A branch beside a waiting step continues without waiting for the verdict, and so does any step whose inputs are ready while a slower step started with it still runs. Tests: `a branch beside a parked step continues before the verdict`, `a step starts while a slower sibling still runs`, `mixed policies — a step the absorbed failure made ready runs to its end, and the fatal failure still fails the run`, `fatal failure — a sibling that completed before it: its dead branch is skipped and the step it made ready runs to its end`, `fatal failure — an 'errorRoute' sibling settled before it still routes: its pruned branch is skipped and Recover runs to its end`, (determinism) `a fatal failure beside a sibling — the tail is stable for a fixed order of settling`; on a real Temporal server, `a branch beside a parked gate completes before the verdict`.
2. A step that would start to wait in a run that is already failing does not: no `node_waiting`, no `waiting` status. A step already waiting takes its verdict and the run fails after it, as under the wave, unless its wait yields to the failure (point 4 of "A fatal failure"). Tests: `a step that returns waiting after the failure is not parked`, and the others of points 3 to 5 under "A fatal failure".
3. In a run that fails, a branch pruned by a step finishing after the failure gets no `node_skipped`, and the reported error is the first failure handled, not the first in node order. Tests: `fatal failure — a sibling that completes after it propagates nothing: no skip, and its successor never starts`, `fatal failure — an 'errorRoute' sibling settled after it routes nothing`, `two fatal failures: the first processed names the run's error, even when a step declared earlier fails later`, `two fatal failures — the first processed names the run's error, neither propagates`.
4. `node_skipped` events follow the completion that caused them instead of the end of the wave. Tests: `node_skipped follows its completion while a slower sibling still runs`, `node_skipped follows the completion that pruned it, before anything that completion made ready starts`.
5. A step reads the outputs of its ancestors only; a template that refers to a step in a parallel branch fails with `template_unresolved`, or in an optional form, `{{nodes.b.x?}}` or `| default:'n/a'`, gives `''` or its default and the run goes on. Test: `a step reads its ancestors only`.
6. With several declared outcomes from steps with no path between them, the run's is the one of the step earliest in `definition.nodes`. Dead ends and visible outputs are listed in that order too. Tests: `two outcomes from parallel steps: the step earliest in definition.nodes names the run's, not the first to complete`, `two parked nodes resolved in reverse order: definition order picks the winner`, `dead ends are reported in definition order`, `visible outputs follow definition order`, (determinism) `a join — visibleNodeIds follows definition.nodes order, not edge order`.
7. Events of parallel branches appear in the order the branches progress. Test: `events of parallel branches appear as the branches progress`.
8. A step whose `node_waiting` write fails on every attempt drops its wait. It still fails through its error policy, but a later verdict is refused instead of accepted and dropped. If its verdict landed while the write was retried, the step completes with that resolution instead of failing. Tests: `a failed announcement fails the node through errorPolicy and abandons its wait`, `a failed announcement after the verdict landed completes the node with the verdict`.

A flow with none of these shapes behaves as before: the other tests of the runner pass unchanged.

### Why a gate

A run recorded by the wave runner is not safe to replay on this scheduler. It issues other commands only if the run has one of four shapes: a step that completes while a sibling still runs and makes another step ready or skipped; a step that settles after a fatal failure and would have pruned a branch; a step that would start to wait after a fatal failure; a `node_waiting` write that failed on every attempt. Such a run, open across the deploy, fails its next workflow task with a nondeterminism error (`TMPRL1100`); it can then only be terminated in Temporal, not cancelled through the API, and its row in the backend stays open. A run whose two commands of the same activity type swap order can fare worse: replay matches commands by type and sequence, not by arguments, so it can replay without an error and hand a recorded result to the wrong step.

Shipped without a gate, the change could go out only with no run open, which by this package's replay contract is a major release that asks for a drain (`packages/temporal/README.md`, "Versioning and replay"). A parked run can be open for days, so a drain means cancelling work people are doing.

### Behind a gate

- `runGraph` asks `versioning.isPatched('wb-event-scheduler')` once, before its first command. No runs `runGraphInWaves`, yes runs the event scheduler, and the answer holds for the whole run. Temporal answers through `patched()`: a run whose history lacks the marker (every run started on 0.4.0 or earlier) answers no; a new run records the marker as its first command and answers yes. Tests: `a run recorded without the event scheduler runs in waves: a branch beside a parked step waits for the verdict`, `a new run asks once, before its first event, and takes the event scheduler`; in `packages/temporal/test/parallel-branches.test.ts`, `a new run records the event scheduler marker before any other`.
- `wave-runner.ts` is a verbatim copy of the runner released in 0.4.0, and frozen: no fixes and none of the behaviour above, `yieldsToFailure` included. Its only edit reads `resolution` from the wait hook's new return. It keeps asking the patches it asked (`wb-running-status-at-start`). Its suite, `src/wave-runner.test.ts`, is the 0.4.0 suite with no assertion changed, and every released history in `packages/temporal/test/replay/histories/` (0.1.0 to 0.4.0) replays through the gate on it (`replays every history recorded before the current code`). Only `0.4.0-branch-beside-park.json`, recorded from the 0.4.0 tag after that release, has one of the four shapes above, so it is the one that fails if the gate sends an old run to the scheduler (`a history recorded before the event scheduler fails when the gate sends it there`).
- A frozen copy costs one change, not two: every later change to scheduling is made in the scheduler only. The wave runner stays in the workflow bundle until no recorded run needs it, and leaves at the next major, whose notes ask to drain the runs that predate the marker (follow-up: remove-wave-runner).
- The gate holds forward only. A worker on 0.4.0 cannot replay a history that carries the marker, so a release with the gate rolls forward while runs started on it are open, never back.
- An engine with no recorded runs answers yes to every patch (the default `VersioningPort`), so it always takes the scheduler. Test: `a branch beside a parked step continues before the verdict`, which passes no `VersioningPort`.

### How determinism is tested

- `graph-runner.replay-determinism.test.ts` runs each topology ten times against identical deterministic ports and compares every port call. `a parked step with a branch beside it: the port-call sequence is identical across runs` covers a branch running beside a parked step, and `a fatal failure beside two parked steps: both still take their verdicts, identically across runs` the `awaitResolution` calls in a failing run.
- In the unit tests the ports settle in a fixed order of microtasks. A test that needs a step to settle later holds it (`holds` and `release`) or holds one of its event writes, so the test sets the order of completions, not timing.
- The released histories in `packages/temporal/test/replay/histories/` replay unchanged through Temporal's own replayer, on the wave runner. Every scenario is also recorded on the scheduler, and two came with it: `branch-beside-park`, a branch that completes beside a parked step before its verdict, and `fatal-beside-park`, a fatal failure beside a parked step that still takes its verdict before the run fails. The second issues the same commands on the wave runner; it guards the scheduler's path through a failing run.

## Alternative Options Considered

- **Replace the wave runner in place** — rejected. With no run open at the deploy it works, but by this package's contract it is a major with a drain ("Why a gate").
- **A version field in the run input that picks the runner** — rejected. The history already records which code started a run, and `patched()` reads it; a field would need every caller that starts a run to set it, and a run started by an older caller has none.
- **A gate that keeps the wave runner alive for fixes** — rejected. Every later scheduling change would then be made twice. Frozen, it only has to replay what 0.4.0 recorded.
- **`Promise.race` to wait for the next completion** — rejected. Replay-audit rule 4 bans it in the sandbox; a promise the loop resolves itself does the same job.
- **Outcome, dead ends and visible outputs in completion order** — rejected. They would depend on which parallel branch finished first.
- **A step reads every output completed so far, as under the wave** — rejected. What a step could read would depend on timing.
- **Not executing a step whose `node_started` had not landed when the failure was handled** — rejected, see point 2 of "A fatal failure".
- **Failing at once and abandoning the open waits** — this log's first decision (13.11.2026), reversed on 19.11.2026. A person working on a task in a parallel branch does not know the system step that failed; a verdict refused with `node_not_waiting` raises questions only an administrator can answer, and the failure is theirs to fix. A wait that yields to the failure keeps the first decision: nobody acts on it.

## Consequences

- **Pros**
  - A branch beside a waiting step runs on.
  - In a run that does not fail, what a step reads and how the run ends depend only on the graph and on what happened, never on which branch finished first.
  - Runs open at the upgrade finish on the runner they started on; no drain.
- **Cons**
  - A template that reads a step in a parallel branch now fails with `template_unresolved` on a new run, or in an optional form (`?`, `| default:`) silently gives `''` or its default. The release notes mark it **Breaking.**
  - When steps with no path between them both declare an outcome, a new run keeps the one of the step earliest in `definition.nodes`; the wave runner kept the one from the earliest wave, and within a wave the first in edge order (difference 6). An app may store or branch on that value, so the release notes mark it **Breaking.** too (11.12.2026).
  - Two runners live in the workflow bundle until the next major.
  - In a run that fails, timing decides which error is reported and how far the other branches got.
  - A run that failed beside a step waiting for a person stays open until the step's verdict, possibly for days; its `failed` status comes only then. A wait that yields to the failure does not hold it.
  - Ancestors are computed for every step once the run has started, before its start step runs, and again on every replay: `O(nodes × (nodes + edges))`. Flows of dozens of steps do not feel it, but a graph of many thousands can keep that workflow task past its timeout, and the run never starts a step. Only a size limit at publish stops such a graph.

## Status

Accepted
