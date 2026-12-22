# Replay histories

Event Histories recorded from real runs, replayed against the current workflow code so
a change that would break a run already in flight fails in CI instead of in production.
A workflow can wait for days, so this is the guard that lets the package be edited
between releases at all.

`replay.test.ts` is the harness. It starts a real Temporal (an in-memory dev server via
`@temporalio/testing`), runs every scenario in `../fixtures/replay-scenarios.ts`, and then
does four separate things. The first three read what came back from that run. The fourth
runs every scenario a second time under a different worker configuration, so the file
performs two live executions per scenario:

1. **Counts the scheduled activities per type.** One `executeNode` per node that ran, one
   `emitEvent` per emitted event, one `updateStatus` per status write (`running` at the start
   and the terminal one; a parked run adds `waiting` and a second `running`). An extra activity anywhere in
   `runGraph` moves one of those numbers.
2. **Replays the history it just recorded.** Same code, same history — proves the run is
   reproducible under Temporal's own replayer, not only under the re-execution harness in
   `execution-core`.
3. **Replays every committed history in `histories/`.** The cross-version guard. This is
   the one that fails when today's code would issue commands a run recorded on older code
   never made. It goes through `Worker.runReplayHistories`, so one broken history reports
   alongside the others instead of hiding them. It also insists that every scenario has a
   recording and every recording belongs to a scenario; the version prefix is free.
4. **Runs every scenario again with the workflow cache off** (`maxCachedWorkflows: 0`), so
   every workflow task replays from the first event instead of resuming, and re-checks
   the counts from (1) and what the store received. No sticky queue is used at all in
   this mode, so a side effect that runs on replay shows up as an extra activity or write.

(3) is the only check that can catch a break against code that is already deployed, because
it is the only one comparing the current code to a recording it did not make. (2) cannot:
the history it replays was recorded by the same code moments earlier.

(4) is not in that bucket. It re-runs the scenario live and checks two of its four
assertions against hand-written fixture expectations, and it is the only check that
exercises the uncached path at all. What it cannot see is a cross-version break, since it
only ever runs the current code.

## The scenarios

One file per path through the sandbox code. A change that leaves one path alone can still
move the commands on another, so every scenario replays on every run.

| File                                    | Graph                                                             | Path it protects                                                                                                                                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<version>-parallel-wave.json`          | `start → (left, right) → join`                                    | The happy path. A fan-out is the only shape that puts two commands in a single workflow task, where the wave runner's `Promise.all`, or the scheduler starting every ready step, becomes visible to Temporal.                                           |
| `<version>-fail-policy.json`            | `start → (fail, sibling) → join`                                  | A node failing under the default `fail` policy: the sibling still finishes, the join is never reached, `execution_failed` closes the run and the Workflow Execution fails.                                                                              |
| `<version>-incomplete-branch.json`      | `start → route ─[yes]→ taken`                                     | `route` names a port with no edge: `taken` is skipped as `branch_not_taken`, the run closes `incomplete` and the Workflow Execution completes.                                                                                                          |
| `<version>-cancel-mid-run.json`         | `start → block`                                                   | A cancel while `block` is in flight: the non-cancellable cleanup emits `execution_cancelled` and the Workflow Execution closes as Canceled.                                                                                                             |
| `<version>-parked-decision.json`        | `start → gate → after`                                            | A node that parks the run and a verdict that resumes it: the accepted `resolveNode` update, the `node_waiting` emit, the `waiting`/`running` status writes and the resume. The other scenarios stay green when a command moves on this path.            |
| `<version>-parked-pair.json`            | `start → (gate-a, gate-b) → join`                                 | Two nodes park side by side and take their verdicts one after the other. The first verdict completes its node while the other still waits, so the run writes one `waiting`/`running` pair and the join runs once.                                       |
| `<version>-fatal-beside-park.json`      | `start → (gate, fail)`                                            | A fatal failure while a node waits: `fail` throws after `gate` has parked with a one-hour deadline, `gate` still takes its verdict and completes, its timer is cancelled, then `execution_failed` closes the run. Recorded from the event scheduler on. |
| `<version>-deadline-expired.json`       | `start → gate ─[resumed]→ after-resume, ─[expired]→ after-expiry` | A deadline that passes with no verdict: the timer fires and `gate` completes onto `expired` with `resolvedBy: 'timer'`, so `after-expiry` runs and `after-resume` is skipped. Recorded from the event scheduler on.                                     |
| `<version>-deadline-verdict-first.json` | the same graph, with a one-hour deadline                          | A verdict before the deadline: the timer is cancelled and never fires, `after-resume` runs and `after-expiry` is skipped. Recorded from the event scheduler on.                                                                                         |
| `<version>-deadline-changed.json`       | the same graph, with a two-second deadline                        | A due time moved one second later while `gate` waits: the accepted `changeNodeDeadline` Update, the `node_deadline_changed` emit, the first timer cancelled and the second firing, so `after-expiry` runs. Recorded from the event scheduler on.        |
| `<version>-delay.json`                  | `start → delay → after`                                           | A Delay nobody acts on: it waits with `yieldsToFailure` and a one-second period, its timer fires, it completes with `resolvedBy: 'timer'` and no port, and `after` runs. Recorded from the event scheduler on.                                          |
| `<version>-branch-beside-park.json`     | `start → (gate → after, side → beyond)`                           | A branch beside a waiting node. On the event scheduler `side` and `beyond` complete while `gate` waits, then the verdict resumes `after`; the 0.4.0 recording, made on the wave runner after that release, runs `beyond` only after the verdict.        |

Which runner a set replays on follows from the `wb-event-scheduler` marker in it. The released
sets, 0.1.0 to 0.4.0, carry none and replay on the frozen wave runner in
`execution-core/src/wave-runner.ts`; the `v0-` set carries it and replays on the event scheduler,
as does every set from the release that ships the scheduler on.

Most scenarios issue the same commands on both runners, so the released sets alone would still
replay if the gate sent them to the scheduler. `0.4.0-branch-beside-park.json` is the exception:
recorded from the 0.4.0 tag after that release, it is a wave-runner run whose commands differ on
the scheduler. Its driver sent the verdict once `gate` had written `waiting` and `side` had
completed, since on that runner `beyond` waits for the verdict. `a history recorded before the
event scheduler fails when the gate sends it there` replays every set without the marker on a
bundle whose gate always answers yes, and expects exactly that file to fail with a nondeterminism
error. `fatal-beside-park`, the deadline scenarios and `delay` have no released set until the release that
ships the scheduler records one.

The cancel scenario parks its executor until the driver has cancelled the run, so the
recording always catches the activity open. The late completion then meets a closed run,
which Temporal core logs as one "Activity not found on completion" warning. A green run
also logs "Activity failed" and "Workflow failed" from the fail-policy scenario, which
fails a node on purpose. All three are expected; nothing is wrong with a run that has them.

The parked-decision scenario delivers its verdict through a real `resolveNode` update once
the store has seen the `waiting` status, which the workflow writes only after it accepts
verdicts for the node. Since a determinism break surfaces at the first divergent command,
replaying its full history also stands in for every run still parked mid-history when a
deploy lands.

## Recording a history

From the harness, which is what the committed files come from (`0.4.0-branch-beside-park.json`
aside, see above). Name the scenario so the others keep guarding what they recorded:

```bash
UPDATE_REPLAY_HISTORIES=<scenario>[,<scenario>] pnpm --filter @workflowbuilder/temporal test
```

`UPDATE_REPLAY_HISTORIES=1` re-records every scenario; see rule 3 before reaching for it.
Adding a scenario means adding an entry to `../fixtures/replay-scenarios.ts`, recording
it by name, and describing it in the table above. The harness fails until the file exists.
Recordings land under the `v0-` prefix unless `REPLAY_HISTORY_VERSION` says otherwise;
the section after the rules covers when to set it. An existing file is never overwritten:
the harness fails and names it, so a release recorded without the version variable does
not rewrite the previous set. The same refusal fails `UPDATE_REPLAY_HISTORIES=1` for every
scenario that already has a file under the prefix; record the missing ones by name instead.
`REPLAY_HISTORY_OVERWRITE=1` is the explicit way to re-baseline.

Or from a real run against a local stack, for a scenario the harness cannot stage.
`historyToJSON` writes the same shape, so the two are interchangeable. Read the whole output
before committing it. The first event carries the `WorkflowExecutionInput`, including the
`variables` and `global` bags, and a recording from a real run also carries every `executeNode`
argument set and result, every accepted verdict, every node's `config`, and the text of every
error. All of it is recorded verbatim. The harness recordings carry only empty bags and a
synthetic graph.

```bash
temporal workflow show --workflow-id execution-<id> --output json > histories/<version>-<scenario>.json
```

## Rules once files live here

1. A failing replay means today's code would issue commands the recorded run never made.
   What to do about it depends on which recording is red; see the last section.
2. Do not edit or delete a history while runs recorded by that version may still exist.
   New behaviour gets a new file next to the old ones.
3. Regenerating a file resets what it guards. Rewriting a history from current code turns
   the cross-version check into a self-check, which is why the harness refuses to overwrite
   without `REPLAY_HISTORY_OVERWRITE=1`. Record by scenario name when adding one; `=1` with
   the overwrite flag is for a deliberate re-baseline of every scenario, never for making a
   red test green.

## Versions and the `v0-` prefix

A `v0-` recording comes from code no release has shipped yet. It guards unreleased changes
between releases: a new scenario gets its first recording here, and a change behind
`patched()` re-records the `v0-` set, which then covers the new path while the released
sets cover the old one. Every release records every scenario again under the version it ships, in the
release PR right after `pnpm release:version temporal`. The commands live in one place,
`packages/RELEASE.md` § "Release procedure (maintainer)", and the release script prints them.

The recording run writes `<version>-<scenario>.json` next to the earlier files and leaves them
untouched; the next run replays everything, old sets included. Once the version's own set
replays, the `v0-` files describe nothing the release does not, so the release PR deletes
them and runs the tests once more. Each release adds its own set this way, and rule 2 keeps
the earlier released ones where they are. The set is recorded rather than renamed from `v0-`:
a recording has to come from the exact code that ships.

## What a red cross-version test means

**Published recordings**: a red replay is a compatibility break with runs that may be
sitting in someone's Event History for days. Guard the change with `patched()`, or
declare a major with a note to drain in-flight runs first. `runGraph` reaches `patched()`
through `VersioningPort`; `wb-running-status-at-start` is the example. Do not re-record:
that throws away the only evidence of what the published version actually did.

**`v0-` recordings** guard code that has not shipped. A red replay is a design signal: read
the change first, and if the new command genuinely belongs on that path, re-record the
scenario with `REPLAY_HISTORY_OVERWRITE=1` and say so in the commit message. `patched()` is
not needed and no major is due for code no release has shipped. From the release that
records its own set, the published-recording rules apply.

### Reading the change

Only some things move the command sequence, so the triage is quick.

Adds a command, and will turn the test red:

- a new `emitEvent` / `executeNode` / `updateStatus` call, or an existing one moved or removed
- a timer, including `sleep` and a `condition` given a timeout
- anything above reached on a path an older run also took

Adds nothing, and leaves the test green:

- registering a signal, query or update handler (`setHandler`) — workflow-local state, never written to history
- a `condition()` that is awaited without a deadline, or never reached at all
- changing only the _arguments_ of an existing emit

Both halves are verified, not assumed: a stand-in for the durable-pause seam (an update
handler registered unconditionally, plus an unreached `condition()`) replays the
committed history green, while one extra `emitEvent` in `runGraph` fails it with a
`DeterminismViolationError`.
