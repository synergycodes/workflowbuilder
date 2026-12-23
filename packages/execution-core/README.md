# @workflow-builder/execution-core

Pure mechanism for executing workflow graphs — no Temporal, no HTTP, no database, no node vocabulary. Defines ports, runs the graph topologically, and provides a registry mechanism that adapter packages (workers, engines) wire up against their own concrete node unions.

## Why it exists

The execution layer is split into hexagonal layers so graph traversal knows nothing about the workflow engine or the node vocabulary. Temporal is the engine Workflow Builder ships and tests; the ports below are the seams it plugs into.

```
backend route  ──▶  WorkflowEnginePort<TNode>  ──▶  TemporalWorkflowEngine  ──▶  Temporal

worker         ──▶  runGraph<TNode>(input, ActivityRunnerPort<TNode>, EventEmitterPort, VersioningPort?)
                                                  │
                                                  └──▶  consumer's NodeExecutorRegistry<TNode>
```

`execution-core` owns the middle column: the ports, `runGraph`, the registry mechanism, and the template resolver. It owns nothing about any specific product's nodes.

## Two entry points

```json
"exports": {
  ".": "./src/index.ts",
  "./workflow": "./src/workflow.ts"
}
```

- `@workflow-builder/execution-core` — full surface: `runGraph`, ports, registry, `resolveExecutor`, template resolver, the period grammar, the `NodeExecutionError` family. Use from activities, tests, backend adapters, and from AI Studio's editor, which checks a deadline's period with `isDeadlineAfter`.
- `@workflow-builder/execution-core/workflow` — sandbox-safe subset: `runGraph`, `parseDuration`, context type, ports only. Use from code running inside Temporal's V8 sandbox (`workflows/*.ts`).

The split exists because Temporal workflows run in a V8 sandbox that lacks `TransformStream`, `fetch`, and other Web APIs pulled in transitively by I/O-heavy executor code. Importing the root barrel from a workflow file would break the sandbox bundle.

## Generic over the consumer's node union

Everything that touches nodes is parameterized over `TNode extends BaseNode`. `BaseNode` is `{ id; type; config: unknown }` plus optional fields which the layer that builds the `WorkflowExecutionInput` lifts out of the authored properties: three the runner reads, `label`, `errorPolicy` and `role`, and two it never reads, `decisionRequest` and `delay`, which the backend and the node's executor use. That is the only thing the runner needs to know. Each consumer defines its own concrete discriminated union (e.g. `type AiStudioNode = TriggerNode | AiAgentNode | DecisionNode`) and binds it at the registry and port-instantiation sites; intersect the variants with `BaseNode` so those fields stay declared.

```ts
import type { BaseNode } from '@workflow-builder/types/workflow-execution/execution-model';

type MyNode = BaseNode & { type: 'my/source' | 'my/transform'; config: { /* … */ } };

const registry: NodeExecutorRegistry<MyNode> = {
  'my/source':    (node, ctx) => /* … */,
  'my/transform': (node, ctx) => /* … */,
};
```

The mapped-type registry refuses to compile if a key drifts away from the union or if an executor's parameter shape doesn't match the variant for its key.

## Structure

```
src/
├── graph-runner.ts          # `runGraph`: the event scheduler over nodes/edges — engine-agnostic, generic in TNode
├── wave-runner.ts           # The wave runner of @workflowbuilder/temporal 0.4.0, frozen: finishes runs recorded before the event scheduler
├── resolve-start-node.ts    # Entry-shape rule: exactly one `role: 'start'` node, no orphans
├── execution-context.ts     # Readonly context passed to every node executor
├── ports/
│   ├── workflow-engine.port.ts   # submit(), cancel(), resolveNode(), optional changeNodeDeadline() — implemented by adapters (TemporalWorkflowEngine, …)
│   ├── activity-runner.port.ts   # executeNode() via proxyActivities; optional awaitResolution() inside the workflow
│   ├── event-emitter.port.ts     # emitEvent(), updateStatus() — implemented by worker via proxyActivities
│   └── versioning.port.ts        # isPatched() — implemented by the Temporal adapter via patched()
├── registry/                # NodeExecutorRegistry<TNode> mapped type + resolveExecutor<TNode>
├── templates/               # Variable/expression interpolation (`{{nodes.x.output}}`)
├── duration.ts              # The period grammar: `parseDuration`, `MIN_DURATION_MS`, `MAX_DURATION_MS`
├── deadline-after.ts        # `isDeadlineAfter`: a deadline's period, literal or one template reference plus its unit
└── compare-date-time.ts     # One rule for isBefore / isAfter / isEqual / isNotEqual on date and time strings
```

Concrete executors and node configs live in the worker package that consumes them — see [`apps/execution-worker`](../../apps/execution-worker) for the AI Studio reference setup (`ai-studio/trigger`, `ai-studio/ai-agent`, `ai-studio/decision`) which builds against this core.

## How a run is scheduled

`runGraph` starts each step as soon as it is ready and handles completions one at a time, in the order they arrive. A step is ready when all its incoming edges are resolved and at least one is live; the run ends when no step runs and none waits. So a branch beside a waiting step runs to its end before the verdict. A step reads the outputs of its ancestors only, the steps from which a path of edges leads to it: a reference to a step in a parallel branch is unresolved, whatever finished first.

The gate: `runGraph` asks `versioning.isPatched('wb-event-scheduler')` once, before its first command. A run recorded before `@workflowbuilder/temporal` 0.5.0 has no such marker and finishes on the wave runner (`wave-runner.ts`), a frozen copy of the 0.4.0 runner: steps start in waves, each wave waits for its slowest step, and a step reads every output completed before its wave. The wave runner takes no fixes and leaves at the next major, which asks for a drain. It still calls helpers it shares with the event scheduler (`resolveStartNode`, `withRedactedPayloads`, `extractDeepestError`, `isPortRouted`), so a change to one of them reaches old runs too: `wave-runner.test.ts` and the recorded histories must stay green. An engine with no recorded runs answers yes, so it always takes the event scheduler.

What changed from the wave runner, how a fatal failure beside a waiting step plays out, and the test behind each rule: [event-scheduling.decision-log.md](./event-scheduling.decision-log.md). The sections below describe the event scheduler.

## Adding a new node executor (in a consumer package)

1. Define the node variant in your consumer package (e.g. `apps/<your-worker>/src/domain/<your>-nodes.ts`):

   ```ts
   export type MyTransformNode = {
     id: string;
     type: 'my-product/transform';
     config: { mode: 'lower' | 'upper' };
   };

   export type MyNode = MyTransformNode | /* other variants */;
   ```

2. Implement the executor — pure logic in `executors/<name>.ts`, async/with-I/O in `activities/<name>.ts`:

   ```ts
   import type { ExecutionContext } from '@workflow-builder/execution-core';

   import type { MyTransformNode } from '../domain/my-nodes';

   export function executeTransform(node: MyTransformNode, _ctx: ExecutionContext) {
     // …
   }
   ```

   An executor that returns `nextPort` promises a live route — see [Incomplete runs](#incomplete-runs) for what happens when nothing is wired to it, and [Outcomes](#outcomes) for the one completion that may leave its port unrouted on purpose. For what to throw when it cannot produce a result, see [Transient vs permanent failures](#transient-vs-permanent-failures).

3. Register it in your worker's `NodeExecutorRegistry<MyNode>`:

   ```ts
   const registry: NodeExecutorRegistry<MyNode> = {
     'my-product/transform': executeTransform,
     // …
   };
   ```

The registry's mapped type — `{ [K in TNode['type']]: NodeExecutor<Extract<TNode, { type: K }>> }` — gives you full narrowing: each entry's executor sees its variant's config concretely, with no casts.

The registry is a plain object, and `node.type` is an arbitrary string that reaches the runner from whatever authored the diagram. So every lookup keyed by it goes through `Object.hasOwn` rather than a bare index, or a node typed `constructor` resolves `Object.prototype.constructor` and gets it called as its executor. `resolveExecutor` does this for you; anything else you key by `node.type` has to do the same. Building the registry with `Object.create(null)`, or handing the runner a `Map`, removes the hazard at the source rather than at each lookup.

## Transient vs permanent failures

An executor declares at the throw site whether the failure is worth another attempt. The engine adapter reads the declaration and decides whether to retry the node; the runner never infers it from a status code.

| Throw                                      | Meaning                                                                      | Example                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `PermanentNodeExecutionError(code, msg)`   | A retry would fail identically. The node stops on its first attempt.         | Rejected API key, a 400, a config the node can never satisfy. |
| `TransientNodeExecutionError(code, msg)`   | A later attempt could succeed. Retried under the engine's own policy.        | Timeout, rate limit, 5xx.                                     |
| `NodeExecutionError(code, msg)` or `Error` | Unclassified. Retried exactly as before — marking is opt-in, never inferred. | Anything you have not made a judgment call about yet.         |

Both classes extend `NodeExecutionError`, so `code` keeps working as it always did, and so does a consumer subclass of either:

```ts
throw new PermanentNodeExecutionError('bad_api_key', 'Provider rejected the API key');
throw new TransientNodeExecutionError('rate_limited', 'Provider rate limit hit', { cause: error });
```

Two things this does **not** do. Marking an error transient does not raise the attempt limit — the engine's retry policy still caps it, so transient buys visibility rather than persistence. And classification is orthogonal to `errorPolicy` below: it decides whether the node is _retried_, while `errorPolicy` decides what the graph does once the node has finally given up.

For a classified failure the `node_failed` payload also carries the attempt the node died on (`attempt`), which is the only place a retry count is visible — the runner cannot observe retries itself, so the count is reported by the adapter. An unclassified failure emits exactly what it always did.

## Per-node error policy

Each node can declare an `errorPolicy` on its `BaseNode` (sibling to `config`, as are `label` and `role`). The runner consults it after catching a node error and decides whether to propagate, absorb, or route the failure.

| Policy         | When the node throws                                                                                                                                                                                                                                                                                    | Use case                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `'fail'`       | (default) Emit `node_failed`, then abort the workflow with `execution_failed` and end the run as `{ status: 'failed' }`, which the engine adapter surfaces as a failed run (Temporal closes it as Failed).                                                                                              | Unrecoverable infra / programming bugs.                 |
| `'continue'`   | Emit `node_failed`, set `nodeOutputs[id] = { error: { message, code? } }`, schedule downstream nodes through every outgoing edge **except** those tagged with the reserved `'errorRoute'` handle.                                                                                                       | Best-effort steps; downstream inspects the error.       |
| `'errorRoute'` | Emit `node_failed`, set the same `{ error }` output, but only follow outgoing edges whose `sourceHandle === 'errorRoute'`. The success branch is pruned by the standard skip-propagation path. If no `'errorRoute'` edge exists, the run ends **incomplete** (see [Incomplete runs](#incomplete-runs)). | Retry-with-fallback, send-to-DLQ, compensating actions. |

`'errorRoute'` piggybacks on the same `nextPort` mechanism decision nodes use — non-`'errorRoute'` edges are pruned through the standard skip-propagation path, so deep dead branches stay dormant.

The events say which edges the run took. `node_completed` carries `nextPort` when the executor returned a non-empty one, and `node_failed` carries `nextPort: 'errorRoute'` under that policy. On `node_completed`, a missing `nextPort` means every non-error edge. On `node_failed`, it means no error edge was taken (under `'continue'` the success edges go live), or a run recorded before this field existed, where a routed failure carries none either. The rule the runner routes by is `isPortRouted` in `@workflow-builder/types/workflow-execution/edge-routing`.

Only `'fail'` ends the run as failed. A node that fails under `'continue'` is absorbed by the graph: `node_failed` is still emitted, so the failure stays visible to anyone tailing events, but the run itself completes — `runGraph` returns `{ status: 'completed' }` and the engine reports a successful run. `'errorRoute'` absorbs the failure the same way only when the error port is actually routed; the same failure with no live `'errorRoute'` edge ends the run as `{ status: 'incomplete' }` — see [Incomplete runs](#incomplete-runs).

### `'errorRoute'` is a reserved `sourceHandle`

The string `'errorRoute'` is reserved as the runner's error-routing port name — deliberately the same literal as the policy, so the wiring reads consistently from schema to runner. Edges tagged with `sourceHandle === 'errorRoute'` fire **only** when the upstream node failed with policy `'errorRoute'`. Every other propagation path — success, `'continue'` on error, decision branching — prunes them. That means:

- A successful node with an unconnected error branch never fires it.
- A `'continue'` failure flows the error output to **regular** downstream edges only; the dedicated error branch stays dormant.
- Decision nodes must not use `'errorRoute'` as a branch handle.

```ts
const node: MyNode = {
  id: 'fetch-customer',
  type: 'my/http-call',
  config: { url: '…' },
  errorPolicy: 'errorRoute',
};
```

If a node with `'errorRoute'` policy fails but has no outgoing edge tagged `'errorRoute'`, the failure is recorded as `node_failed`, any regular branch it pruned reports `node_skipped` (see [Skipped nodes](#skipped-nodes)), and the run ends **incomplete** — the policy named a port and nothing was wired to it. See [Incomplete runs](#incomplete-runs). For deliberate absorption, use `'continue'` on a node with no downstream edges: it records `node_failed` and ends the branch without claiming a route it does not have.

## Skipped nodes

A node whose every incoming edge resolved without a live route never runs — a decision picked another branch, an `'errorRoute'` failure pruned the success branch, or the node sits downstream of one of those. The runner emits a `node_skipped` event for each, so an operator tailing the stream can tell "this node was never reached" from "this node is still pending".

| `payload.reason`          | Meaning                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `'branch_not_taken'`      | At least one predecessor ran and routed elsewhere — this is the head of the dead branch.        |
| `'upstream_skipped'`      | Every predecessor was itself skipped — this node sits deeper inside an already-dead branch.     |
| `'error_route_not_taken'` | The node hangs only off `'errorRoute'` edges whose sources never error-routed — nothing failed. |

`'error_route_not_taken'` is what a healthy run reports for the error handlers it never needed, so it reads apart from a branch something actively routed away from. It is the reason a UI would render quietly, or hide by default.

The reason does not depend on the order a node's predecessors happen to resolve in: one live-but-pruned incoming edge is enough to make it `'branch_not_taken'`, and a node hanging off both a routed-away branch and a dormant error edge reports `'branch_not_taken'` — the routing decision outranks the dormant handler.

Events are emitted right after the completion that pruned the node is handled, and before any step that completion made ready starts; within one completion they follow a breadth-first walk from the completed step. A skipped node emits exactly one `node_skipped` and no `node_started`/`node_completed`, so it stays absent from `nodeOutputs` — downstream joins see only the live predecessors' outputs.

In a run that fails, a completion handled before the fatal (`'fail'`) failure still emits its skips, before the terminal `execution_failed` — a failed run is where the "never taken" / "never reached" distinction matters most. A step that completes after the failure propagates nothing, so the branch it would have pruned gets no `node_skipped`. Nodes downstream of the fatal node itself emit nothing either: they were never resolved, which is not the same as being skipped.

A `node_skipped` emit that exhausts its retries is swallowed and the run carries on. The event is advisory — a node that was never going to execute must not be able to abort an otherwise healthy run — and the sequence number the failed emit consumed leaves a gap the backend drain steps over.

## Incomplete runs

A run is **incomplete** when a node returned a non-empty `nextPort` and no outgoing edge went live. A falsy `nextPort` — `''`, or a `null` that unvalidated config lets through — counts as no port, mirroring the router, which treats a falsy `nextPort` as unrestricted routing. Each occurrence is a _dead end_, recorded as `{ nodeId, port }`; the run finishes everything else it can reach, then emits a single terminal `execution_incomplete` event naming every one of them in `definition.nodes` order, sets the execution status to `'incomplete'`, and returns `{ status: 'incomplete', deadEnds }`.

It is deliberately **not** a failure. Nothing threw, so the engine closes the run normally — the Temporal adapter returns rather than raising an `ApplicationFailure`, and the Workflow Execution shows as Completed. What changes is the run's own status, so an operator can tell "the graph ran" from "the graph ran everything it was supposed to".

| Shape                                                          | Run status                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A decision routes to a handle no edge carries                  | **incomplete**                                                                   |
| A completion carrying an `outcome` routes to an unwired handle | completed with an outcome, successors `node_skipped` — see [Outcomes](#outcomes) |
| A decision node with no outgoing edges at all                  | **incomplete**                                                                   |
| An `'errorRoute'` failure with no `'errorRoute'` edge          | **incomplete**                                                                   |
| A plain leaf (returns no `nextPort`)                           | completed                                                                        |
| A leaf whose `nextPort` is `''` (or otherwise falsy)           | completed — falsy means "no port", same as the router                            |
| A decision routes to a wired handle; other branches pruned     | completed, others `node_skipped`                                                 |
| A successful node whose only outgoing edges are error edges    | completed — `nextPort` is undefined, so the success path is simply a leaf        |
| A `'continue'` failure on a leaf                               | completed                                                                        |
| Nodes that never became ready (a cycle)                        | **failed** — see below                                                           |

Failure always wins. An unhandled node failure returns before the terminal check, and the stall check runs ahead of it, so a run reports incomplete only where it would otherwise have reported completed.

`Workflow stalled: nodes never became ready` stays a **failure** and keeps its own name. A stall is the scheduler genuinely unable to proceed — a cycle, or a dangling-edge bug — where an incomplete run has finished and simply did not reach everything. Two different conditions, two different words.

## Outcomes

A completion may declare the run's business result: `outcome: { value, resolvedBy }`, both open strings. The runner checks its shape only; meaning is the application's. The execution backend writes `{ value: 'rejected', resolvedBy: 'human' }` when a person rejects at a decision node.

`nextPort` says where the graph goes, `outcome` says what the run means, and the two are independent. A completion with an outcome may leave its port unrouted on purpose: no dead end, the successors are skipped, run `completed`. With the edge drawn the graph continues and the outcome is recorded all the same. When several steps declare one, an ancestor's outranks its descendants', so on one path the earlier step's stands, and between steps with no path between them the run keeps the outcome of the one earliest in `definition.nodes`, regardless of which completed first; `failed` and `incomplete` still win over `completed` and drop it. Every declaration makes its own unrouted port a deliberate end, but only that one is recorded, so the others leave no trace in the result or in `deadEnds`.

On `completed`, `execution_completed` carries `{ outcome: { value, resolvedBy, nodeId } }` and `updateStatus` receives `{ value, resolvedBy }` as its fourth argument; without an outcome nothing changes. The runner checks the shape only: an object whose `value` and `resolvedBy` are non-blank strings, other keys ignored. Anything else counts as no outcome, so a shapeless one cannot hide a dead end. The Temporal adapter's validator is stricter at the update boundary: it refuses an outcome carrying any other key, as it refuses every unknown key of the envelope.

## Recorded step inputs and payload redaction

Every `node_started` event records what the step was given: `{ config, visibleNodeIds }` — the node's frozen config plus the ids of every output visible at start (the same set the executor receives: the outputs of the step's ancestors, the steps from which a path of edges leads to it, in `definition.nodes` order, with integer-like ids first as `Object.keys` lists them; more than the direct predecessors, but never a step in a parallel branch). The output _values_ are deliberately not copied: each is already recorded exactly once, at a lower sequence, in its own `node_completed` event — or `node_failed`, for a failure absorbed by errorPolicy `'continue'`/`'errorRoute'` — so copying them would grow Postgres, the SSE stream, and Temporal history quadratically with graph depth while adding no information (Temporal history already carries one quadratic term from the `executeNode` arguments; see the [history budget](../temporal/README.md#payload-size-and-the-history-budget)). `reconstructNodeInputs(events, nodeId)` joins the ids back to the values and returns `{ config, nodeOutputs }`, a faithful record for diagnosing a failure or replaying a step with corrected input. A field lifted out of `config` onto the node, such as `decisionRequest` or a Delay's `delay`, is not in the event: it travels in the workflow input, so the run's snapshot and Temporal's history hold it. `variables`, `global`, and `triggerPayload` are not recorded in the event stream. The first two are identical for every step of the run, and the trigger payload is already frozen on the execution row. All three do travel in every `executeNode` argument set, so Temporal's own history carries them; see the [`@workflowbuilder/temporal` README](../temporal/README.md#what-event-history-records). Events recorded before inputs were captured carry no payload, which is why `NodeStartedEvent.payload` is optional — `reconstructNodeInputs` returns `undefined` for those.

Every `emitEvent` payload — inputs, outputs, errors — passes through `redactSensitive` (`redact.ts`) before it crosses `EventEmitterPort`. Event history is immutable on every surface it lands on (Postgres, SSE, and Temporal's own history via activity args), so secrets must never reach it in the first place; redacting inside the runner, before the emit activity, is what keeps every emitted payload clean on all three. Matching is key-based (`SENSITIVE_KEY_RULES`: `apiKey`, `secret`, `password`, `*token`, …) and replaces the whole subtree under a matched key with `'[REDACTED]'`. The walk is copy-on-write — the original objects continue on into execution — and depth-capped (see replay-audit rule 8). A secret arriving as a _value_ rather than under a matched key — a resolved template, say — is not caught (follow-up: value-based-redaction). Encrypting Temporal's own history, where `executeNode` activity args still carry real values, is planned separately (follow-up: temporal-payload-codec).

## Template references

`resolveTemplate(template, context)` (in `src/templates/`) interpolates `{{namespace.path}}` references against the live `ExecutionContext`. Three forms are supported - **strict by default**, with two opt-in modifiers for missing values:

| Form                                    | Behavior when the path resolves to `undefined` |
| --------------------------------------- | ---------------------------------------------- |
| `{{nodes.x.response}}`                  | throws `Unresolved template reference`         |
| `{{nodes.x.response?}}`                 | substitutes `''`                               |
| `{{nodes.x.response \| default:'tbd'}}` | substitutes the literal default                |

A modifier triggers **only when the resolved value is strictly `undefined`** - the namespace, node, or one of the dot-path segments does not exist on the live context. `null`, `''`, and `0` count as real values and pass through unchanged. The default literal is single-quoted and cannot contain a single quote; use `?` when you need an empty fallback.

A reference is parsed exactly as the variable picker stores it: `{{namespace.path}}` with no whitespace inside the braces and no empty path segment. `{{ nodes.x }}`, `{{nodes.x }}` and `{{nodes.x? }}` are malformed; whitespace is tolerated only around the `|` and `:` of the default modifier. The namespaces are the ones `VariableReference` (`@workflow-builder/types/variables/variables`) declares.

The strict default is deliberate: a typo in a prompt template should fail the run, not silently leak a broken token into an LLM. The opt-in modifiers exist for fields where the absence of a value is a legitimate runtime state (an optional trigger field, an output that only exists on one branch of a decision).

Both failures are thrown as `PermanentNodeExecutionError` (codes `template_malformed` and `template_unresolved`), so the engine does not retry the node: a retried node receives the same context, and a reference that failed once fails identically every time.

Authors typing references in the workflow builder UI: see the [variable picker guide](https://www.workflowbuilder.io/docs/guides/use-variable-picker/).

## Periods

A deadline's period, and any other period a node waits for, is written as a number followed by its unit: `ms`, `s`, `m`, `h` or `d`, such as `30s`, `90m`, `1.5h` or `3d`. The number may have a fractional part; a sign, an exponent, a space or a missing unit is refused. `parseDuration(text)` (in `src/duration.ts`) answers the period in milliseconds, or `undefined` for text it refuses and for a period above `MAX_DURATION_MS`, the ceiling of a protobuf Duration (3652500 days). `0s` parses; a caller that needs a period above zero compares with `MIN_DURATION_MS`, one nanosecond, below which the Temporal server reads a timer as unset.

`isDeadlineAfter(text)` (in `src/deadline-after.ts`) is the rule for a deadline's `after` where a graph is accepted: a period above zero, or exactly one template reference followed by its unit, such as `{{trigger.settings.waitDays}}d`, whose value is only known once the run reaches the step. The reference must be one `resolveTemplate` parses, in a namespace it knows; text around it, a second reference or a reference without a unit is refused. The executor resolves the reference when the step starts to wait and parses the result with `parseDuration`. The backend's publish check, on a decision step's deadline and on a Delay's period, and AI Studio's "Expires after" and "Wait for" fields all call `isDeadlineAfter`, so the editor and the server refuse the same text.

## Date and time comparison

`compareDateTime(left, right, operator)` (in `src/compare-date-time.ts`) is the one rule for `isBefore`, `isAfter`, `isEqual` and `isNotEqual` on date and time strings, so every executor that compares them (the decision executor in `apps/execution-worker`, an API step in a fork) orders them the same way. It never calls `new Date(text)`:

- A value set in the editor is zone-less wall time (`2026-01-15`, `09:00`, `2026-01-15T09:00`) and is read from its digits with `Date.UTC`: the workflow zone, which is UTC for now, regardless of the zone the worker runs in.
- A value with a zone (`2026-01-15T09:00:00Z`, an upstream output declared as `format: 'date-time'`) is an instant and is read as such.
- A bare time compares by clock, against another clock or the clock inside a datetime. A bare date compares by day. Everything else compares by moment. `isBefore` and `isAfter` are inclusive.
- The result is `undefined` when either side is not a date or time, or when a clock meets a bare date; the caller then compares the pair the way it would any text.

Known limitation: a bare time that arrives with a zone (`09:00:00+02:00`) is compared as the clock written in it. `compare-date-time.non-utc.test.ts` pins `TZ=Europe/Warsaw`, because CI runs in UTC and would not notice a local-time reading creeping back in. Why the model: `packages/sdk/src/utils/time-iso.decision-log.md`.

## Adding a new workflow engine

1. Implement `WorkflowEnginePort<TNode>` (`submit`, `cancel`, `resolveNode`, and optionally `changeNodeDeadline`, which moves a waiting node's due time). To run nodes that park, give the `ActivityRunnerPort` an `awaitResolution(nodeId, deadline?)` that records the wait and returns `{ resolution, abandon?, dueAt? }` synchronously, before any `await`. When the waiting result carries `deadline: { afterMs, onExpiry }`, the engine resolves the node with `onExpiry` once `afterMs` has passed with no verdict, and returns the due time as `dueAt`, which `runGraph` puts in the `node_waiting` payload. `abandon` drops the wait when its `node_waiting` write fails, or at the run's first fatal failure when the waiting result carries `yieldsToFailure: true`, and returns `false` if the wait already resolved. Without `awaitResolution` a waiting result fails the run with `waiting_unsupported`.
2. Wire it up in `apps/backend/src/engine/index.ts` (swap `TemporalWorkflowEngine` for the new adapter).
3. Make sure your engine wires `runGraph` (or equivalent traversal) to its activity primitives.
4. Translate a `{ status: 'failed' }` outcome from `runGraph` into your engine's own failure vocabulary. `runGraph` never throws for node failures — it reports them by return value — so an adapter that ignores the outcome will close failed runs as successful. See `run-workflow.ts` for the Temporal case, which raises `ApplicationFailure.nonRetryable` (only a `TemporalFailure` fails a Workflow Execution; anything else fails the workflow _task_ and retries it forever).
5. An engine that replays recorded runs passes `runGraph` a `VersioningPort` backed by its own versioning primitive (Temporal: `{ isPatched: patched }` in `run-workflow.ts`). The default answers true for every patch and fits only an engine with no recorded runs.

## Replay determinism

`runGraph` is **safe to run inside a Temporal workflow sandbox.** It is re-exported from `@workflow-builder/execution-core/workflow` precisely so it can sit on the workflow side of the activity boundary, and the algorithm is constrained to operations whose result is fully determined by `WorkflowExecutionInput`.

In practice this means:

- **No clock reads, no random.** `runGraph` does not call `Date.now()`, `new Date()`, `Math.random()`, or `crypto.randomUUID()`. Timestamps and IDs come from the caller (via `WorkflowExecutionInput`) or from activities (which record their own time outside the sandbox).
- **No I/O.** Every side effect — node execution, event emission, status updates — flows through `ActivityRunnerPort` / `EventEmitterPort`. The Temporal adapter implements these via `proxyActivities`, so Temporal caches their results in history and returns the same value on replay.
- **Deterministic iteration.** Internal state lives in `Map`s keyed by node id, read by key or in `definition.nodes` order. ES2015+ guarantees `Map` and `Set` iterate in insertion order, so `for…of` traverses predictably.
- **Completions in arrival order.** The event scheduler handles completions one at a time, in the order they arrive. Every completion rests on activity results or Updates recorded in history, so Temporal reproduces that order on replay. Which steps run, what they read, why a step is skipped and how a run ends do not depend on it, except in a run that fails ([`event-scheduling.decision-log.md`](./event-scheduling.decision-log.md)). The wave runner reads `Promise.all` results positionally. `Promise.race` and `Promise.any` are not used.
- **No top-level side effects.** `graph-runner.ts` and `wave-runner.ts` export only function declarations. Nothing reads the environment or instantiates dated objects at import time.

A regression test (`graph-runner.replay-determinism.test.ts`) runs each canonical topology (linear, fan-out, diamond, decision, skip, dead end, failure, stall) ten times against an identical deterministic port mock and asserts the resulting sequence of `EventEmitterPort` calls, statuses, and activity invocations is byte-equivalent across runs.

A full audit — every potential source of non-determinism enumerated with a verdict, plus maintenance rules for future contributors — lives in [`replay-audit.md`](./replay-audit.md). Read it before adding code that runs inside `runGraph`.

## Logging

Reference adapters and activity executors log through `LoggerPort` rather than calling `console` directly, so consumers can route output into pino, Datadog, Loki, or any other stack without forking.

```ts
export interface LoggerPort {
  debug(message: string, bindings?: LogBindings): void;
  info(message: string, bindings?: LogBindings): void;
  warn(message: string, bindings?: LogBindings): void;
  error(message: string, bindings?: LogBindings): void;
  child(bindings: LogBindings): LoggerPort;
}
```

`child(bindings)` returns a logger that merges the given fields into every subsequent line. Routes and executors layer in correlation IDs (`requestId`, `workflowId`, `executionId`, `nodeId`) once at the seam, so downstream sinks already have them in every record.

### Where logger lives

`LoggerPort` is **not** passed into `runGraph`, and `runGraph` does **not** import it. The runner is re-exported from the sandbox-safe entry (`@workflow-builder/execution-core/workflow`) and runs inside Temporal's V8 workflow context, where every call to `new Date()` poisons history replay. Lifecycle signals (`execution_started/completed/incomplete/failed`, `node_started/completed/failed`, `node_skipped`) already flow through `EventEmitterPort` — operators tail those for run-time observability of a workflow.

Use `LoggerPort` outside the sandbox — in HTTP routes, in activity executors (LLM calls, HTTP retries), at app startup.

```ts
import { createConsoleLogger } from '@workflow-builder/execution-core';

const logger = createConsoleLogger({ component: 'execution-worker' });

// inside an activity (lives outside the sandbox)
async function executeMyNode(node, context, deps: { logger: LoggerPort }) {
  try {
    return await callExternalService(node);
  } catch (error) {
    deps.logger.error('external call failed', {
      executionId: context.executionId,
      nodeId: node.id,
      error: { message: String(error) },
    });
    throw error;
  }
}
```

### Log levels

| Level   | Use for                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------- |
| `debug` | Per-node / per-step traces. Off by default in production; sinks filter by level.                              |
| `info`  | Lifecycle events at seams: HTTP request received, execute requested, cancel requested, worker started.        |
| `warn`  | Recoverable issues that callers should see: validation rejected, retry exhausted, fallback engaged.           |
| `error` | Unrecoverable failures with structured `{ error: { message, code? } }` shape (same as `node_failed` payload). |

Keep `error` payloads aligned with the corresponding `EventEmitterPort` event when one exists — an operator correlating an SSE event with a log line by `executionId` should see the same error shape on both sides.

### Console adapter

`createConsoleLogger` is the zero-dependency default. Pass `{ pretty: true }` in dev for human-readable single-line output; the default (JSON) is the production format that ships cleanly to structured sinks.

```ts
import { createConsoleLogger } from '@workflow-builder/execution-core';

export const logger = createConsoleLogger({ component: 'backend' }, { pretty: process.env.NODE_ENV !== 'production' });
```

### Swapping in pino (or anything else)

```ts
import pino, { type Logger } from 'pino';

import type { LogBindings, LoggerPort } from '@workflow-builder/execution-core';

function fromPino(pinoLogger: Logger): LoggerPort {
  return {
    debug: (message, bindings) => pinoLogger.debug(bindings ?? {}, message),
    info: (message, bindings) => pinoLogger.info(bindings ?? {}, message),
    warn: (message, bindings) => pinoLogger.warn(bindings ?? {}, message),
    error: (message, bindings) => pinoLogger.error(bindings ?? {}, message),
    child: (bindings: LogBindings) => fromPino(pinoLogger.child(bindings)),
  };
}

const logger = fromPino(pino({ level: 'info' }));
```

The same adapter pattern works for any logger that exposes leveled methods and a `child(bindings)` factory.
