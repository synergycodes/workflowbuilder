# @workflowbuilder/temporal

Run [Workflow Builder](https://www.workflowbuilder.io) diagrams as durable [Temporal](https://temporal.io) Workflow Executions.

[![npm version](https://img.shields.io/npm/v/@workflowbuilder/temporal.svg)](https://www.npmjs.com/package/@workflowbuilder/temporal)
[![license](https://img.shields.io/npm/l/@workflowbuilder/temporal.svg)](./LICENSE)

- **Source:** <https://github.com/synergycodes/workflowbuilder/tree/main/packages/temporal>
- **Changelog:** <https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/CHANGELOG.md>
- **Issues:** <https://github.com/synergycodes/workflowbuilder/issues>
- **Guide:** <https://www.workflowbuilder.io/docs/guides/use-with-temporal/>
- **Sample:** <https://github.com/synergycodes/workflowbuilder/tree/main/examples/workflow-builder-temporal>
- **Live demo:** <https://aistudio.workflowbuilder.io/>, AI Studio running on this plugin
- **Requires:** Node.js 20.3 or newer, ESM. Tested on every pull request against the `1.23` line of the Temporal TypeScript SDK, and weekly against its newest release.
- **Status:** pre-1.0. The API may still move between minor versions, see [Versioning and replay](#versioning-and-replay).

Workflow Builder is an open-source AI workflow orchestration framework. Its editor, `@workflowbuilder/sdk`, is a React package, and what people draw on the editor's canvas is a diagram: a JSON graph of typed nodes and edges. This package runs that graph on Temporal. A diagram becomes one Workflow Execution and each node becomes an Activity, so retries, timeouts, cancellation and full Event History come from Temporal. Each node activity carries the node's label as its Summary, so Event History reads like the diagram. It is a Temporal Plugin: it registers the activities that execute a graph and ships the workflow-side runner you re-export from your own workflows module.

What it owns and what stays yours:

| This package                                              | Your application                                         |
| --------------------------------------------------------- | -------------------------------------------------------- |
| How a graph executes: traversal, scheduling, error policy | What each node does: one executor function per node type |
| Event ordering and sequence numbering                     | Where events and statuses are persisted (the store port) |
| The activity contract and its default timeouts            | Connection, credentials, deployment                      |

## Install

```bash
npm install @workflowbuilder/temporal @temporalio/worker @temporalio/activity @temporalio/client @temporalio/workflow @temporalio/plugin
```

The `@temporalio/*` packages are peer dependencies, as in Temporal's own plugins, and **all of them have to be one version**. Temporal's packages pin each other exactly, so a different version of one installs second copies of the others. Listing them explicitly, at the version your worker uses, is what keeps a package manager from resolving a newer one for this package alone.

A backend that only starts and cancels runs uses `@temporalio/client` at run time, but declare the other peers too, at the same version, so the package manager does not pick its own. `@temporalio/worker` is the one it may leave out, and it is an optional peer for exactly that reason. This release is tested against the `1.23` line.

## Worker

```ts
import { NativeConnection, Worker } from '@temporalio/worker';
import { type BaseNode, WorkflowBuilderPlugin } from '@workflowbuilder/temporal';
import { fileURLToPath } from 'node:url';

// One variant per node type in your editor's palette. `type` is the key of its executor.
type HttpRequestNode = BaseNode & { type: 'my-app/http-request'; config: { url: string } };
type DecisionNode = BaseNode & { type: 'my-app/decision'; config: { branches: { sourceHandle: string }[] } };
type MyNode = HttpRequestNode | DecisionNode;

const plugin = new WorkflowBuilderPlugin<MyNode>({
  // One executor per node type. Whatever your nodes do lives here.
  executors: {
    'my-app/http-request': async (node, context) => ({ output: await callApi(node.config, context) }),
    // A branching node also returns `nextPort`: the `sourceHandle` of the edge to follow.
    'my-app/decision': (node, context) => ({ output: null, nextPort: pickBranch(node, context) }),
  },
  // Where execution events and status transitions land.
  store: {
    async emitExecutionEvent(executionId, sequence, type, payload, nodeId) {
      /* insert a row */
    },
    async updateExecutionStatus(executionId, status, errorMessage, outcome) {
      /* update the run; the terminal 'completed' write may carry the run's outcome */
    },
  },
});

const worker = await Worker.create({
  connection: await NativeConnection.connect({ address: process.env.TEMPORAL_ADDRESS }),
  taskQueue: plugin.taskQueue,
  workflowsPath: fileURLToPath(new URL('workflows.ts', import.meta.url)),
  plugins: [plugin],
});

await worker.run();
```

Pass your node union as the plugin's type parameter. Without it every executor's `node` is `never`, because the registry is keyed by the literal `type` of each variant. With it, TypeScript refuses to compile until every node type has an executor.

### workflows.ts

This file is yours, and `workflowsPath` in `Worker.create` above points at it. Temporal keeps workflow code apart from the rest of the worker: at startup it bundles that one module with everything it imports and loads the bundle into a V8 sandbox, and every export of the module becomes a workflow type the worker can run. This package ships its workflow ready to use; your module only has to export it:

```ts
export { runWorkflow } from '@workflowbuilder/temporal/workflow';
```

That one line is required. The bundler sees only the module you hand it, so a plugin cannot register a workflow on your behalf, and the client starts the workflow by that export name.

Node activities default to 10 minutes and 2 attempts. To give some node types their own timeout and retry cap, build the workflow instead of re-exporting it, and hand the same map to the plugin:

```ts
// node-activity-profiles.ts
import { DEFAULT_NODE_ACTIVITY_PROFILE, type NodeActivityProfiles } from '@workflowbuilder/temporal/workflow';

export const nodeActivityProfiles: NodeActivityProfiles = {
  // A thinking-mode model needs room; keep an explicit retry cap.
  'my-product/ai-agent': { startToCloseTimeout: '30m', retry: { maximumAttempts: 3 } },
  // Change one field and inherit the rest.
  'my-product/decision': { ...DEFAULT_NODE_ACTIVITY_PROFILE, startToCloseTimeout: '30s' },
};
```

```ts
// worker.ts
const plugin = new WorkflowBuilderPlugin({ executors, store, nodeActivityProfiles });
```

```ts
// workflows.ts
import { createRunWorkflow } from '@workflowbuilder/temporal/workflow';

import { nodeActivityProfiles } from './node-activity-profiles';

export const runWorkflow = createRunWorkflow({ nodeActivityProfiles });
```

Keep the export named `runWorkflow`: that is the name the client starts. Entries are whole profiles, so a node type either has a complete entry or gets `DEFAULT_NODE_ACTIVITY_PROFILE`. A `startToCloseTimeout` is a number followed by `ms`, `s`, `m`, `h` or `d`. `node-activity-profiles.ts` ends up in the workflow bundle, so it imports from `@workflowbuilder/temporal/workflow` too (see [Entry points](#entry-points)).

**Use one constant on both sides.** The plugin validates the map at `Worker.create`, so a bad profile fails the deploy. `createRunWorkflow` alone validates only on the first workflow activation, and a map handed to the plugin but not to `createRunWorkflow` gives you a green deploy with every node on the default profile.

### Failures and retries

A node activity gets the attempts its profile allows. An executor can settle the question itself:

```ts
import { PermanentNodeExecutionError, TransientNodeExecutionError } from '@workflowbuilder/temporal';

// A rejected API key, a 400, a template that cannot render: another attempt changes nothing.
throw new PermanentNodeExecutionError('auth_rejected', 'API key rejected');
// A timeout, a 429, a 5xx: worth another attempt, within the profile's cap.
throw new TransientNodeExecutionError('rate_limited', 'Rate limited');
```

A permanent failure is not retried at all. A transient one retries up to the profile's `maximumAttempts`, and so does anything thrown unclassified. The error code and the attempt it died on land in the `node_failed` event. `node_completed` and `node_failed` also carry `nextPort`, the edge the run left the node through; how to read it, including runs recorded before it existed, is in the execution-core README under ["Per-node error policy"](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/README.md#per-node-error-policy).

### Resolving `{{…}}` references

A reference has the form `{{namespace.path}}`, for example `{{nodes.writer-1.response}}`. `resolveTemplate` resolves references against the `ExecutionContext` your executor receives, the same way the reference worker does:

```ts
import { resolveTemplate } from '@workflowbuilder/temporal';

const prompt = resolveTemplate(node.config.systemPrompt, context);
```

Four namespaces resolve, each from one field of the context: `nodes` reads `nodeOutputs`, `trigger` reads `triggerPayload`, and `variables` and `global` read the fields of the same name. A plain reference that does not resolve throws. Two modifiers opt into a fallback instead: `{{nodes.writer-1.response?}}` yields `''`, and `{{nodes.writer-1.response | default:'n/a'}}` yields `n/a`. A value that is not a string is inserted as JSON.

A reference has no whitespace inside the braces and no empty path segment: `{{ nodes.writer-1.response }}` fails as `template_malformed`. Whitespace is allowed only around the `|` and `:` of the `default` modifier. The variable picker of the Workflow Builder editor writes references in this form. The full grammar is in the execution-core README under ["Template references"](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/README.md#template-references).

Both failures are a `PermanentNodeExecutionError`, so the node is not retried:

- `template_malformed`: the reference does not follow the grammar, for example `{{nodes.writer?x}}`.
- `template_unresolved`: the path, or the namespace, does not exist in the context.

### Cancellation and Worker crashes

The plugin does not heartbeat node activities. Cancelling a run therefore does not interrupt an executor that is already running: the run closes `cancelled` without waiting for it, while the executor runs to the end. Its side effects still happen, and its result is dropped.

For the same reason, a Worker that crashes in the middle of a node is noticed only when that node's [`startToCloseTimeout`](https://docs.temporal.io/encyclopedia/detecting-activity-failures#start-to-close-timeout) expires. The node then gets its next attempt, if its profile allows one. A shorter `startToCloseTimeout` for that node type makes Temporal notice sooner. It still has to cover how long the node really runs.

## Client

```ts
import { TemporalWorkflowEngine, lazyClient } from '@workflowbuilder/temporal/client';

const engine = new TemporalWorkflowEngine({
  // A ready Client, or a factory awaited on first use so process start does not depend on
  // Temporal being reachable. A failed attempt is retried on the next call; lazyClient closes
  // the connection of each failed attempt, which a factory built on Connection.connect would leak.
  client: lazyClient({ address }, { namespace }),
});

await engine.submit({ workflowId, executionId, definition, triggerPayload: {}, variables: {}, global: {} });
await engine.cancel(executionId);
const { error } = await engine.resolveNode({
  executionId,
  nodeId: 'approval-1',
  resolution: { output: 'approved', nextPort: 'approved' },
});
const moved = await engine.changeNodeDeadline({
  executionId,
  nodeId: 'approval-1',
  dueAt: '2026-12-14T10:00:00+01:00',
});
```

The engine and the worker default to the same task queue (`workflow-execution`). Override it in both places together, or leave both alone.

## What the plugin does not do

Three things are deliberately yours, and knowing which they are makes debugging much easier:

- **It does not bundle the workflow.** See `workflows.ts` above.
- **It does not configure the connection.** Address, TLS and credentials stay in your code; `lazyClient` only opens a connection from the options you pass it.
- **It does not own storage.** Persistence arrives through the `store` port, so any database works.

## Entry points

| Import                               | Use it for                                                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@workflowbuilder/temporal`          | Worker side: the plugin, `createActivities`, the `RUN_WORKFLOW_NAME`, `RESOLVE_NODE_UPDATE_NAME` and `CHANGE_NODE_DEADLINE_UPDATE_NAME` constants, types |
| `@workflowbuilder/temporal/client`   | Starting and cancelling runs, delivering verdicts, moving due times; `lazyClient` for a client factory                                                   |
| `@workflowbuilder/temporal/workflow` | Sandbox-safe: `runWorkflow` to re-export, event emitter, profiles, the `resolveNode` and `changeNodeDeadline` updates                                    |

`/workflow` is the only entry point that is safe inside Temporal's V8 sandbox. The split also means a backend that only starts runs never pulls in the worker package and its native binary.

Also exported, for the pieces the quick start does not touch: `DEFAULT_NODE_ACTIVITY_PROFILE` and `DEFAULT_DATABASE_ACTIVITY_PROFILE` are what every activity gets unless a profile says otherwise; `PermanentNodeExecutionError` and `TransientNodeExecutionError` (both extending `NodeExecutionError`) let an executor say whether a failure deserves another attempt. The rules behind profiles are in [activity-profiles.md](https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/activity-profiles.md); how node labels reach Event History is in [event-history-labels.md](https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/event-history-labels.md).

## Pausing a run for a human

An executor that returns `{ waiting: true }` instead of a completion parks the run at that node. Nothing polls and, without a deadline, no timer is set: the workflow stops producing commands, so a parked run costs nothing while it waits and survives worker restarts, redeploys and weeks of idleness. Only the nodes that depend on the waiting node wait with it; see [Branches beside a waiting node](#branches-beside-a-waiting-node).

```ts
const plugin = new WorkflowBuilderPlugin({
  executors: {
    'my-app/approval': () => ({ waiting: true }),
    // ...the rest of your executors
  },
  store,
});
```

The run status moves to `running` when the run starts, right after `execution_started` and the start-node check; a graph that fails that check goes straight to `failed`. A run started before 0.3.0 keeps its old sequence and writes `running` only on a resume. While parked, the store sees a `node_waiting` event for the node and the run status moves to `waiting`. It returns to `running` once the last waiting node has resolved, so two nodes parked at once produce a single `waiting`/`running` transition. That `waiting` and the `running` after it are written once the workflow has started accepting a verdict for the node, so acting on either is never too early. Every `waiting` and `running` write is advisory: it can land after a cancel, even after the terminal status, so a store must not let it replace a cancel it recorded or a terminal status.

The verdict arrives as a Workflow Update, `resolveNodeUpdate`:

```ts
import { executionWorkflowId } from '@workflowbuilder/temporal';
import { resolveNodeUpdate } from '@workflowbuilder/temporal/workflow';

const handle = client.workflow.getHandle(executionWorkflowId(executionId));
await handle.executeUpdate(resolveNodeUpdate, {
  args: [{ nodeId: 'approval-1', resolution: { output: { decision: 'approved' }, nextPort: 'approved' } }],
});
```

The `resolution` is the completion the node finishes with, exactly as if its executor had returned it: `output` becomes the node's output for everything downstream, and `nextPort` routes the graph. This package passes it through untouched. What a verdict contains, and who may deliver one, is your application's contract.

A resolution may also carry `outcome: { value, resolvedBy }`, the run's business result. The runner then treats an unrouted `nextPort` as a deliberate end, closes the run `completed`, records `{ outcome: { value, resolvedBy, nodeId } }` on `execution_completed` and passes `{ value, resolvedBy }` as the fourth argument of `updateExecutionStatus`; a store that ignores it loses the result. This package reads neither string. The rule in full is in the execution-core README under ["Outcomes"](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/README.md#outcomes).

A waiting result may also carry `deadline: { afterMs, onExpiry }`. The workflow then computes the due time from workflow time, sends it as `dueAt` in the `node_waiting` payload, and completes the node with `onExpiry`, as if a verdict had brought it, when no verdict has come by then. The timer's Temporal Summary is the node's label. `afterMs: 0` expires the node as soon as it parks, without a timer; an `afterMs` that is not a number from 0 to the protobuf Duration ceiling (3652500 days) fails the node with `deadline_invalid` before it parks. The Temporal server caps a timer at 100 years, so a longer deadline is accepted, and `dueAt` names the later time, but the node expires 100 years after it parks. A run started before 0.5.0 runs on the wave runner, which passes no deadline: it waits without a timer and its `node_waiting` carries no `dueAt`.

While such a node waits, `engine.changeNodeDeadline({ executionId, nodeId, dueAt, changedBy? })`, or the `changeNodeDeadlineUpdate` Workflow Update, moves its due time. `dueAt` is an absolute ISO 8601 time with `Z` or an offset; the answer is `{ dueAt }`, the same instant in UTC. The node keeps waiting and expires at the new time; a time already past expires it at once. The store sees a `node_deadline_changed` event with `{ dueAt, previousDueAt }`, plus `changedBy` when the change names who asked for it (a non-empty string the engine records unread), and no status write. The same time as the current one changes nothing and emits nothing, so a resend is safe. The refusals, validated before acceptance like a verdict's: `deadline_change_malformed`, `deadline_for_unknown_node`, `node_not_waiting`, `deadline_already_resolved` (a verdict came, or the timer fired), `deadline_missing` (the node waits without a deadline) and `deadline_out_of_range` (further ahead than the protobuf Duration ceiling; a time more than 100 years ahead is accepted and, as for `afterMs`, expires the node after 100 years). Through the engine they come back as `{ error: { code, message } }`, plus `run_not_found` and `delivery_timeout` as for `resolveNode`, bounded by the same `resolveTimeoutMs`. The handler answers once the new time is in effect and does not wait for the `node_deadline_changed` write: a write that fails on every attempt leaves the change in effect with no event in the store. A timed-out change may have landed; resending the same time tells. Temporal accepts at most 2000 Updates in one run (`limit.workflowExecution.maxTotalUpdates` on the server), and due-time changes share that count with verdicts: past it, both fail, and the step can no longer be decided. A system that moves a due time on a schedule must stay well below it. On `WorkflowEnginePort` the method is optional, so a port written before it still compiles. The reasons are in [`durable-pause.decision-log.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/src/workflow/durable-pause.decision-log.md).

A waiting node that routes its verdict by port should not use `errorPolicy: 'continue'`. A failure under `continue` has no port, so every non-error edge runs, and approve and reject run together. Use `'fail'` or `'errorRoute'`. The runner does not refuse the combination, so check it where your application accepts a graph.

Because this is an Update and not a signal, the caller gets a synchronous answer, and the update is validated before it is accepted, so a rejected verdict leaves no trace in the run. The rejections, each an `ApplicationFailure` with a stable type: a malformed envelope is `verdict_malformed` (the envelope is an object carrying at most `output`, `nextPort` and `outcome`; `nextPort` must not be the reserved `errorRoute`; `outcome`, when present, is an object with exactly `value` and `resolvedBy`, both non-empty strings; and a missing `output` is read as `undefined`, which is what the default JSON payload converter turns `output: undefined` into), a node id that is not in the graph is `verdict_for_unknown_node`, a node that is not currently waiting is `node_not_waiting` (final: it has not parked, its wait was cancelled, its `node_waiting` write failed on every attempt, or a fatal failure beside it dropped a wait that yields to it), a second verdict for the same node is `verdict_already_delivered`: the first one wins, and a verdict for a node its deadline already resolved is `verdict_after_deadline`. A verdict for a run that has already closed fails at the server. Through `engine.resolveNode` every one of these comes back as `{ error: { code, message } }` instead of a throw, plus `run_not_found` for a closed run and `delivery_timeout` when no worker accepted the update within `resolveTimeoutMs` (default 10 s). A timed-out update may still reach the next worker, so a resend can answer `verdict_already_delivered`; exactly one lands. Cancelling a parked run closes it as `cancelled`, with `execution_cancelled` following the node's `node_waiting` and no `node_failed` recorded for the node that was waiting.

### Branches beside a waiting node

The runner starts each node as soon as its inputs are ready, so a waiting node holds only the nodes that depend on it:

- a parallel branch does not wait for a waiting node: its nodes run while the node waits, and the run status stays `waiting` until the last wait ends;
- a fatal failure beside a waiting node does not end the wait: the node still takes its verdict and a change of its due time, its deadline timer keeps running, and it completes with `node_completed`, but nothing after it runs. A node whose waiting result carries `yieldsToFailure: true` is the exception, for a wait nobody acts on: its wait and its deadline timer are dropped at once, it gets no event after its `node_waiting`, and a later verdict or due-time change answers `node_not_waiting`; only a wait whose verdict already landed completes with `node_completed`. The run fails once the last waiting node has completed and the nodes still running have finished, with `execution_failed` as its last event; until then its status stays `waiting` while a node still waits. A node that would start to wait in a run that is already failing does not: no `node_waiting` and no `waiting` status.

A run started before 0.5.0 keeps the wave runner it started on, and its limits: a parallel branch waits for the wave that holds a waiting node, a waiting node in a deeper wave appears only once the earlier waves resolve, and a fatal failure in the same wave as a parked node closes the run only after the verdict. The rules in full are in [event-scheduling.decision-log.md](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/event-scheduling.decision-log.md).

## What Event History records

Temporal writes every argument you give it into Event History. Replay reads that record back, so nothing can change it later. The record lives while the run is open, then for the namespace's retention period after the run closes. A parked run without a deadline has no timeout, so it stays open until a verdict, a cancel or a terminate: whatever it recorded stays readable for the whole wait, then for the retention period.

This package hands Temporal:

- The workflow input. It carries the whole graph definition, so every node is in the record before the first node runs: its `config`, `label` and `decisionRequest` included.
- The arguments and the return value of every `executeNode` call. The arguments are the node, `variables`, `global`, `triggerPayload`, and the output of each of the node's ancestors, the nodes from which a path of edges leads to it. A run started before 0.5.0 passes the output of every node that finished before the current wave started.
- The input of every accepted `resolveNodeUpdate`: the whole `resolution`, including anything a person typed into it. A rejected verdict is not recorded. An accepted one's `output` then travels like any other node output, in the `executeNode` arguments of the nodes it leads to.
- The input of every accepted `changeNodeDeadlineUpdate`, and the `node_deadline_changed` payload: a node id, times, and the `changedBy` the caller names.
- The arguments of every `updateStatus` call, including the `errorMessage` of a failed run and the `outcome` a verdict declares.
- The payload of every `emitEvent` call `runGraph` makes. This is the only one that `execution-core` redacts first.
- The Temporal Summary of every labelled node activity and deadline timer, taken from `node.label` and clamped (see [`event-history-labels.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/event-history-labels.md)).
- Every failure: the error's message, type and stack, and the run's own final failure. A classified error also carries a `NodeErrorEnvelope` in `details` and the original error in `cause`.

### Secrets

**Keep secret values out of everything this package hands Temporal. Only `emitEvent` payloads are redacted; nothing stops a secret anywhere else from reaching Event History.**

Without a Payload Codec, anyone who can open the Temporal UI can read the record. On Temporal Cloud, Temporal stores it on its own infrastructure.

**You cannot edit a leaked key out of Event History. You can only delete the whole run, and that leaves whatever your own store holds for it: the event payloads `emitEvent` wrote, the trigger payload, the definition. So rotate the key.**

[`execution-core`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/README.md#recorded-step-inputs-and-payload-redaction) redacts inside the workflow, before it calls the `emitEvent` activity, and matches by key name. Everything else in the list above stays as written.

Four rules follow:

- **Keep secrets in the worker's own environment.** The reference worker keeps its model key and its search key there.
- **One secret for the whole installation: capture it at worker start.** An executor is a closure, so capture the value when you build `executors`, as the reference worker does with its keys.
- **A secret that differs per run or per tenant: capture a resolver, not a value.** A closure built at worker start sees the same value on every call. The executor's second argument is the `ExecutionContext`; key the lookup on `context.executionId` or on a non-secret discriminator your backend puts in `variables`, and resolve the secret inside the executor. Temporal never records what the executor does in its own body. It does record the return value and, for any error, the message, type, stack and `cause`, so keep the secret out of all of them, and out of the node itself (`config`, `label`, `decisionRequest`), which travels in the workflow input.
- **A verdict is user input.** Keep secrets out of the decision form, or strip them before the verdict reaches `resolveNode`.

A Payload Codec encrypts payloads before they leave the process. A codec is one part of a data converter, so pass `dataConverter: { payloadCodecs: [codec] }` to `Worker.create`, and the same object to the `Client` you hand `TemporalWorkflowEngine`; verdicts go through that `Client` too, so they are covered. A codec leaves failure messages and stacks in plain text unless the same data converter also sets `failureConverter: new DefaultFailureConverter({ encodeCommonAttributes: true })`. The Temporal UI then needs a codec server to show decoded payloads. Nothing in this package stands in the way, and the plugin ships no codec of its own (follow-up: temporal-payload-codec).

### Payload size and the history budget

Two [server defaults](https://docs.temporal.io/references/dynamic-configuration) bound a run. You can raise or lower them on a self-hosted deployment. On [Temporal Cloud](https://docs.temporal.io/cloud/limits) they are fixed.

| What                                                                  | Warns at | Fails at | Dynamic config        |
| --------------------------------------------------------------------- | -------- | -------- | --------------------- |
| One payload set: an activity's input or result, or the workflow input | 512 KiB  | 2 MiB    | `limit.blobSize.*`    |
| Event History size, per run                                           | 10 MiB   | 50 MiB   | `limit.historySize.*` |

A third default, `limit.historyCount.*`, caps a run at 10,240 events (warn) and 51,200 (fail). An executed node costs about 18 events, a parked one about 40 and a skipped one 6, so the size limits bind first unless node outputs are tiny. The continue-as-new suggestion Temporal raises at 4 MiB or 4,096 events is inert here: this package never calls `continueAsNew`.

Which limit you reach first depends on the size of your node outputs. `runGraph` gives every node the output of each of its ancestors, every node from which a path of edges leads to it, not only the output of its direct predecessors. In a chain that is every node before it, so node 2 receives one output, node 3 receives two, and so on.

Take a chain of N nodes each returning S bytes. The run writes about N(N+3)S ÷ 2 bytes into history. N(N−1)S ÷ 2 of that is `executeNode` arguments. The remaining 2NS is each output written twice more, once as the activity's result and once in its `node_completed` payload. Above about 45 KiB per output the arguments reach 2 MiB before history reaches 50 MiB. Below that size, history goes first. Every call also carries `triggerPayload`, `variables`, `global` and the node itself regardless of S, and a large trigger payload is the usual reason that matters. A verdict's `output` counts as that node's S: it is recorded once in the Update instead of as an activity result, then repeated in every later argument set.

At 100 KiB per output, the `executeNode` arguments pass 512 KiB at node 7. History passes 10 MiB at node 13. The arguments pass 2 MiB at node 22.

A chain is the gentle case. W parallel nodes made ready by one completion each carry the outputs of their ancestors, so a wide fan-out after a deep prefix writes that prefix into history W times. Each `executeNode` is scheduled only after its own `node_started` write lands, and those writes go one at a time, so the W copies leave in separate Workflow Task completions rather than in one.

What an oversize payload does depends on which one it is. The worker checks each outbound payload before sending it. Over the warn threshold it logs `[TMPRL1103]` at `WARN` and sends anyway. Over the error limit it logs at `ERROR` and fails the task instead. The error limit comes from the namespace. The warn threshold does not. It is the worker's own 512 KiB default, and only `NativeConnectionOptions.payloadLimits` moves it, not `limit.blobSize.warn`. That option is experimental, so expect it to change.

- **`executeNode` arguments over the limit** fail the Workflow Task. Temporal retries that task forever, so the run hangs, and a deploy does not free it: on replay the arguments are rebuilt from node outputs already in history, so no executor change can shrink them. Terminate the run. On a self-hosted deployment, raising `limit.blobSize.error` on the server and restarting the worker is the alternative.
- **An `executeNode` return value over the limit** fails the activity attempt. The retry policy re-runs the node, the output is oversize again, and the node fails once the profile's attempts are spent. From there `errorPolicy` decides, as for any other node failure.

`disablePayloadErrorLimit` on the worker skips the check and leaves the limit to the server.

A large model answer is the usual oversize return value. Keep the bulk out of the node's output. Store it where your application already stores blobs, and return only an identifier for it, an S3 key or a row id. The next node then fetches the data itself. This is the claim-check pattern. This package ships no blob store and no fetch helper, so your executor has to do both sides.

## Versioning and replay

This package carries two contracts, not one. The API is the ordinary semver surface. The second is replay compatibility: a workflow can sit in Event History for days, and a new version of this package has to be able to replay a history that an older version recorded.

| Release | API                      | Replay                                                              |
| ------- | ------------------------ | ------------------------------------------------------------------- |
| patch   | no changes               | histories from older versions replay unchanged                      |
| minor   | additions only           | histories still replay; new behaviour sits behind `patched()`       |
| major   | breaking changes allowed | replay may break, and the release notes say to drain in-flight runs |

Pre-1.0 the API surface may still move between minor versions. It is reviewed deliberately, not incidentally. The replay column has no such exception: a 0.x minor still replays histories recorded by earlier 0.x versions. It holds forward only. A run that already took a branch a version added behind `patched()`, whichever version started it, may no longer replay on a worker rolled back below that version: if the branch issued different commands, the Workflow Task fails with a nondeterminism error and retries until a worker of that version or newer returns. So do not roll back while such runs are open. Each `patched()` id lives in `@workflow-builder/execution-core` as a `PatchId`, with the version it came from; one can go only with a major whose notes ask to drain the runs that predate it.

The event scheduler, which starts each node as soon as it is ready, sits behind `patched('wb-event-scheduler')`, from 0.5.0. `runGraph` asks it once, before the run's first command:

- A run started before the upgrade has no marker and keeps the wave runner it started on, so it replays unchanged. Runs open across the upgrade need no drain.
- A run started on 0.5.0 or later records the marker first and runs on the event scheduler. A worker below 0.5.0 cannot replay it, so from the first such run the release rolls forward only while runs started on it are open: fix it with a newer release, not by deploying the previous image.
- The wave runner is frozen: it takes no fixes and none of the event scheduler's behaviour. It leaves at the next major, whose release notes will ask to drain the runs started before 0.5.0.
- The deadline on a waiting node comes in 0.5.0 too and has no `patched()` id of its own: only the event scheduler passes a deadline to the wait, so the gate guards it. A run started before the upgrade keeps the wave runner and ignores a deadline: it waits without a timer until its verdict.
- Upgrade the workers before the backend, or whatever starts runs and moves due times. A run started with a deadline on a worker below 0.5.0 would wait without a timer, and a `changeNodeDeadline` Update sent to such a worker meets a workflow with no handler for it.
- **Breaking.** `ExecutionEventType` gains `node_deadline_changed` and `ResolveNodeRejection` gains `verdict_after_deadline`. A map that names every event type or every rejection code needs both: store `node_deadline_changed` like any other node event, and answer `verdict_after_deadline` as a verdict sent after the step's deadline closed it.
- **Breaking.** On a run started on 0.5.0 or later, a node reads only the outputs of the nodes with a path to it. A template that names a node in a parallel branch fails with `template_unresolved`, and its optional forms (`?`, `| default:`) give `''` or the default without an error. An executor finds no key for such a node in `context.nodeOutputs`. Point such a reference, or such a read, at a node that leads to this one.
- **Breaking.** On a run started on 0.5.0 or later, when nodes with no path between them both declare an outcome, the run keeps the outcome of the node earliest in `definition.nodes`, whichever completed first; a run started earlier keeps the one from the earliest wave, and within a wave the first in edge order. Put the node whose outcome should win first in the definition.

Why the gate, and what a new run does differently: [event-scheduling.decision-log.md](https://github.com/synergycodes/workflowbuilder/blob/main/packages/execution-core/event-scheduling.decision-log.md).

Two notes on the moving parts underneath: Temporal's plugin API is marked experimental upstream, and this package is deliberately a thin layer over `SimplePlugin` to keep that exposure small. The package ships as ESM only.

## Testing

[`TESTING.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/temporal/TESTING.md) covers what is tested, what is not, and how CI gates it.

## License

Apache-2.0
