import { RESERVED_ERROR_HANDLE, isPortRouted } from '@workflow-builder/types/workflow-execution/edge-routing';
import type {
  DeadEnd,
  ExecutionErrorPayload,
  ExecutionOutcome,
  ExecutionOutcomeRecord,
  NodeCompletedPayload,
  NodeFailedPayload,
  NodeSkipReason,
} from '@workflow-builder/types/workflow-execution/execution-events';
import type {
  BaseNode,
  NodeErrorPolicy,
  WorkflowEdgeDefinition,
} from '@workflow-builder/types/workflow-execution/execution-model';

import { extractDeepestError } from './errors';
import type { ExecutionContext } from './execution-context';
import type {
  ActivityRunnerPort,
  CompletedNodeExecution,
  ParkedNode,
  WaitingDeadline,
  WaitingNodeExecution,
} from './ports/activity-runner.port';
import type { EventEmitterPort } from './ports/event-emitter.port';
import type { VersioningPort } from './ports/versioning.port';
import type { WorkflowExecutionInput } from './ports/workflow-engine.port';
import { withRedactedPayloads } from './redact';
import { resolveStartNode } from './resolve-start-node';
import { runGraphInWaves } from './wave-runner';

// How the run ended. Returned rather than thrown so `runGraph` stays engine-agnostic:
// each engine adapter decides how an outcome maps onto its own vocabulary (the
// Temporal adapter raises an ApplicationFailure for 'failed' so the Workflow Execution
// shows as Failed rather than Completed; 'incomplete' closes normally, since nothing
// went wrong). Note a node failing under errorPolicy 'continue' is absorbed by the graph
// and still yields `{ status: 'completed' }` — only an unhandled node failure, a stall,
// or a malformed start (missing, duplicated, or with orphaned nodes alongside it) fails
// the run. 'incomplete' means every route the graph took was followed to its end, but at
// least one of them led nowhere — see `deadEnds`. 'completed' may carry a declared outcome
// (README, "Outcomes").
export type RunGraphOutcome =
  | { status: 'completed'; outcome?: ExecutionOutcomeRecord }
  | { status: 'incomplete'; deadEnds: DeadEnd[] }
  | { status: 'failed'; error: { message: string; code?: string } };

const LATEST_CODE: VersioningPort = { isPatched: () => true };

// Topological scheduler. A node becomes ready only when ALL of its incoming
// edges are resolved (predecessor either completed via a live route, or was
// pruned by a decision node's nextPort), and starts at once (event-scheduling.decision-log.md).
//
// The runner intentionally takes no logger. It is re-exported from the
// sandbox-safe entry (`./workflow`) and therefore runs inside Temporal's
// V8 workflow context, where every call to `new Date()`, `Math.random()`,
// or other non-deterministic source poisons history replay. Lifecycle
// signals (execution_started/completed/incomplete/failed, node_started/completed/failed,
// node_skipped) already flow through EventEmitterPort — operators tail those for run-time
// observability. Activity executors that need real-time logs (LLM failures,
// HTTP retries) hold their own LoggerPort outside the sandbox.
export async function runGraph<TNode extends BaseNode>(
  input: WorkflowExecutionInput<TNode>,
  runner: ActivityRunnerPort<TNode>,
  rawEvents: EventEmitterPort,
  versioning: VersioningPort = LATEST_CODE,
): Promise<RunGraphOutcome> {
  // Asked once, before the first command: a run recorded without the event scheduler finishes on the runner it began on.
  if (!versioning.isPatched('wb-event-scheduler')) {
    return await runGraphInWaves(input, runner, rawEvents, versioning);
  }

  // Every emitted payload is redacted before it crosses the emit boundary — event
  // history (DB, SSE, Temporal's record of the emitEvent args) is immutable, so
  // secrets must never reach it in the first place.
  const events = withRedactedPayloads(rawEvents);

  const adjacency = buildAdjacencyMap(input.definition.nodes, input.definition.edges);
  const inDegree = computeInDegrees(input.definition.nodes, input.definition.edges);

  await events.emitEvent(input.executionId, 'execution_started', { workflowId: input.workflowId });
  const entry = resolveStartNode(input.definition.nodes, inDegree);
  if ('error' in entry) {
    return await failExecution(input.executionId, events, { message: entry.error });
  }
  const startNode = entry.startNode;

  if (versioning.isPatched('wb-running-status-at-start')) {
    await setAdvisoryStatus(events, input.executionId, 'running');
  }

  // pendingPredecessors counts incoming edges not yet resolved (completed OR pruned).
  // liveIncoming counts incoming edges that resolved via a non-pruned route.
  // A node becomes ready when pending hits 0 AND liveIncoming > 0;
  // it's marked 'skipped' (and skip propagates downstream) when pending hits 0 with liveIncoming = 0.
  const state: SchedulerState<TNode> = {
    adjacency,
    pendingPredecessors: new Map(inDegree),
    liveIncoming: new Map(input.definition.nodes.map((node) => [node.id, 0])),
    status: new Map(input.definition.nodes.map((node) => [node.id, 'pending'])),
    livePruneKind: new Map(),
  };

  const ancestors = computeAncestors(input.definition.nodes, input.definition.edges);
  const outputs = new Map<string, unknown>();
  const deadEndOf = new Map<string, DeadEnd>();
  const outcomeOf = new Map<string, ExecutionOutcomeRecord>();
  let fatal: { message: string; code?: string } | undefined;
  const shared: StepShared = { parked: { count: 0 }, yielding: [], failing: () => fatal !== undefined };

  const contextFor = (node: TNode): ExecutionContext => {
    const nodeOutputs: Record<string, unknown> = {};
    for (const id of ancestors.get(node.id) ?? []) {
      if (outputs.has(id)) nodeOutputs[id] = outputs.get(id);
    }
    return {
      workflowId: input.workflowId,
      executionId: input.executionId,
      triggerPayload: input.triggerPayload,
      nodeOutputs,
      variables: input.variables,
      global: input.global,
    };
  };

  const settled: Settled<TNode>[] = []; // completions in the order they arrived
  let wake: (() => void) | undefined;
  let inFlight = 0;

  const startStep = (node: TNode): void => {
    inFlight += 1;
    const done = (entry: Settled<TNode>): void => {
      settled.push(entry);
      wake?.();
    };
    runNode(node, contextFor(node), runner, events, input.executionId, shared).then(
      (result) => done({ kind: 'result', result }),
      (error: unknown) => done({ kind: 'crashed', error }),
    );
  };

  startStep(startNode);
  while (inFlight > 0) {
    if (settled.length === 0) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
    const entry = settled.shift()!;
    inFlight -= 1;
    if (entry.kind === 'crashed') throw entry.error;
    const { result } = entry;
    // After the first fatal failure, running and waiting steps finish and are logged, but nothing propagates.
    if (fatal || 'stopped' in result) continue;

    const newlyReady: TNode[] = [];
    const skipped: SkippedNode[] = [];
    if (result.failed) {
      const policy = resolveErrorPolicy(result.node);
      // A fatal node resolves nothing — no output, no propagation — so its
      // successors keep their pending predecessor count and emit no event.
      // Never reached is a different state from deliberately skipped.
      if (result.abort === true || policy === 'fail') {
        fatal = { message: result.message, code: result.code };
        // A wait whose adapter answers false already took its resolution: it finishes like a running step.
        for (const wait of shared.yielding.splice(0)) {
          if (wait.entry.abandon?.() !== false) wait.stop();
        }
        continue;
      }
      // 'continue' and 'errorRoute' absorb the error into nodeOutputs so downstream
      // nodes can inspect it via the standard `{{ nodes.<id>.output }}` path.
      const errorOutput =
        result.code === undefined
          ? { error: { message: result.message } }
          : { error: { message: result.message, code: result.code } };
      outputs.set(result.node.id, errorOutput);
      state.status.set(result.node.id, 'completed');
      const nextPort = policy === 'errorRoute' ? RESERVED_ERROR_HANDLE : undefined;
      const deadEnd = propagate(result.node.id, nextPort, true, state, newlyReady, skipped);
      if (deadEnd) deadEndOf.set(result.node.id, deadEnd);
    } else {
      outputs.set(result.node.id, result.output);
      state.status.set(result.node.id, 'completed');
      const deadEnd = propagate(result.node.id, result.nextPort, true, state, newlyReady, skipped);
      const declared = declaredOutcome(result.outcome);
      // A declared result makes an unrouted port a deliberate end, so no dead end is recorded.
      if (declared) {
        outcomeOf.set(result.node.id, { ...declared, nodeId: result.node.id });
      } else if (deadEnd) {
        deadEndOf.set(result.node.id, deadEnd);
      }
    }

    // Emitted before anything this completion made ready starts, in `propagate`'s order. A failed
    // emit is swallowed: the event is advisory, so a node that was never going to execute must not
    // be able to abort a run that is otherwise healthy.
    for (const node of skipped) {
      try {
        await events.emitEvent(input.executionId, 'node_skipped', { reason: node.reason }, node.id);
      } catch {
        // Swallowed on purpose — see above. Nothing is logged: this runs inside the
        // Temporal workflow sandbox, which has no LoggerPort.
      }
    }

    // A crash already queued (a cancel, a failed event write) rejects the run before anything new starts.
    const crash = settled.find((pending) => pending.kind === 'crashed');
    if (crash) throw crash.error;
    for (const node of newlyReady) startStep(node);
  }

  if (fatal) {
    return await failExecution(input.executionId, events, fatal);
  }

  // Sanity check: any node still 'pending' with unresolved predecessors never became reachable.
  // Catches every cycle that avoids the start node (resolveStartNode rejects the rest) and
  // dangling-edge bugs that would otherwise surface as a successful completion with parts of
  // the graph never run.
  const stalled: string[] = [];
  for (const [id, pending] of state.pendingPredecessors) {
    if (pending > 0 && state.status.get(id) === 'pending') stalled.push(id);
  }
  if (stalled.length > 0) {
    const message = `Workflow stalled: nodes never became ready: ${stalled.join(', ')}`;
    return await failExecution(input.executionId, events, { message });
  }

  const deadEnds = input.definition.nodes.flatMap((node) => deadEndOf.get(node.id) ?? []);
  if (deadEnds.length > 0) {
    await events.emitEvent(input.executionId, 'execution_incomplete', { deadEnds });
    await events.updateStatus(input.executionId, 'incomplete');
    return { status: 'incomplete', deadEnds };
  }

  // On one path the earlier step declares first; definition order settles only steps with no path between them.
  const outcomeNode = input.definition.nodes.find(
    (node) =>
      outcomeOf.has(node.id) && !(ancestors.get(node.id) ?? []).some((id) => id !== node.id && outcomeOf.has(id)),
  );
  const outcome = outcomeNode && outcomeOf.get(outcomeNode.id);
  if (outcome === undefined) {
    await events.emitEvent(input.executionId, 'execution_completed');
    await events.updateStatus(input.executionId, 'completed');
    return { status: 'completed' };
  }
  await events.emitEvent(input.executionId, 'execution_completed', { outcome });
  await events.updateStatus(input.executionId, 'completed', undefined, {
    value: outcome.value,
    resolvedBy: outcome.resolvedBy,
  });
  return { status: 'completed', outcome };
}

// Emits the terminal failure signals and shapes the outcome. Every failure path routes
// through here so the event, the engine status, and the returned outcome can never drift.
async function failExecution(
  executionId: string,
  events: EventEmitterPort,
  error: { message: string; code?: string },
): Promise<RunGraphOutcome> {
  const payload = error.code === undefined ? { message: error.message } : { message: error.message, code: error.code };
  await events.emitEvent(executionId, 'execution_failed', { error: payload });
  await events.updateStatus(executionId, 'failed', error.message);
  return { status: 'failed', error: payload };
}

type NodeStatus = 'pending' | 'completed' | 'skipped';

type SchedulerState<TNode extends BaseNode> = {
  adjacency: Map<string, AdjacencyEntry<TNode>[]>;
  pendingPredecessors: Map<string, number>;
  liveIncoming: Map<string, number>;
  status: Map<string, NodeStatus>;
  // Nodes with at least one incoming edge pruned while its source was live — an upstream
  // node ran and routed elsewhere. Separates the head of a dead branch from the rest of it
  // when reporting why a node was skipped, and distinguishes a dormant error branch
  // ('error') from one something actively routed away from ('branch').
  //
  // Not a flag overwritten by the last edge resolved: the reason must not depend on the
  // order a node's predecessors resolve in. 'branch' outranks 'error' and is never
  // overwritten, so the recorded kind is a pure function of the set of prunings.
  livePruneKind: Map<string, LivePruneKind>;
};

// How an incoming edge died while its source was still live. 'error' — the edge is
// reserved for error routing and the source never error-routed. 'branch' — anything
// else: a decision picked another handle, or an error-routing source pruned a
// regular branch.
type LivePruneKind = 'branch' | 'error';

type SkippedNode = { id: string; reason: NodeSkipReason };

// Resolves all outgoing edges from `rootId`. For each successor, decrements its
// pending counter, increments live counter if `isPortRouted` takes the edge. When
// pending hits 0, the successor either becomes ready or is marked skipped — and skip walks
// through its own outgoing edges via the same queue, so unreachable subtrees
// don't stall downstream join points and deep dead-branch chains can't blow the
// call stack.
//
// Newly ready nodes land in `out`, newly skipped ones in `skippedOut`; both are
// appended in traversal order and neither is emitted from here, so the caller keeps
// control of event ordering. The return value is a single post-loop verdict about the
// root — it named a port and nothing went live through it — or `undefined`.
function propagate<TNode extends BaseNode>(
  rootId: string,
  rootNextPort: string | undefined,
  rootSourceLive: boolean,
  state: SchedulerState<TNode>,
  out: TNode[],
  skippedOut: SkippedNode[],
): DeadEnd | undefined {
  // Root liveness is static — adjacency never mutates and isEdgeLive reads no
  // scheduler state — so it is computed upfront rather than tracked in the loop.
  const rootRoutedSomewhere = (state.adjacency.get(rootId) ?? []).some(({ sourceHandle }) =>
    isEdgeLive(rootSourceLive, rootNextPort, sourceHandle),
  );

  const queue: { fromId: string; nextPort: string | undefined; sourceLive: boolean }[] = [
    { fromId: rootId, nextPort: rootNextPort, sourceLive: rootSourceLive },
  ];
  while (queue.length > 0) {
    const { fromId, nextPort, sourceLive } = queue.shift()!;
    const successors = state.adjacency.get(fromId) ?? [];
    for (const { node: target, sourceHandle } of successors) {
      const edgeLive = isEdgeLive(sourceLive, nextPort, sourceHandle);
      state.pendingPredecessors.set(target.id, (state.pendingPredecessors.get(target.id) ?? 0) - 1);
      if (edgeLive) {
        state.liveIncoming.set(target.id, (state.liveIncoming.get(target.id) ?? 0) + 1);
      } else if (sourceLive) {
        const kind: LivePruneKind = sourceHandle === RESERVED_ERROR_HANDLE ? 'error' : 'branch';
        if (state.livePruneKind.get(target.id) !== 'branch') {
          state.livePruneKind.set(target.id, kind);
        }
      }

      if ((state.pendingPredecessors.get(target.id) ?? 0) === 0 && state.status.get(target.id) === 'pending') {
        if ((state.liveIncoming.get(target.id) ?? 0) > 0) {
          out.push(target);
        } else {
          state.status.set(target.id, 'skipped');
          skippedOut.push({ id: target.id, reason: skipReason(state.livePruneKind.get(target.id)) });
          queue.push({ fromId: target.id, nextPort: undefined, sourceLive: false });
        }
      }
    }
  }

  // A node that named a port but reached nothing through it. Only a non-empty port
  // counts — truthiness, to mirror `isPortRouted`'s `!nextPort`: config arrives
  // unvalidated, and a falsy port ('' or a smuggled null) routes as "no port" there,
  // so it must not read as a promised route here.
  if (rootNextPort && !rootRoutedSomewhere) {
    return { nodeId: rootId, port: rootNextPort };
  }
  return undefined;
}

function skipReason(kind: LivePruneKind | undefined): NodeSkipReason {
  if (kind === undefined) {
    return 'upstream_skipped';
  }

  return kind === 'error' ? 'error_route_not_taken' : 'branch_not_taken';
}

type NodeRunResult<TNode extends BaseNode> =
  | { node: TNode; output: unknown; nextPort?: string; outcome?: ExecutionOutcome; failed: false }
  // `abort` marks a runner-level abort that outranks the node's own errorPolicy.
  | { node: TNode; message: string; code?: string; failed: true; abort?: true }
  // Returned waiting in a run already failing, or a wait that yields dropped by the failure: no closing event,
  // so no error policy either.
  | { node: TNode; stopped: true };

type Settled<TNode extends BaseNode> =
  | { kind: 'result'; result: NodeRunResult<TNode> }
  | { kind: 'crashed'; error: unknown };

type Wait = { entry: ParkedNode; stop: () => void };

// What a running step shares with the loop. `yielding` keeps the order the waits registered in.
type StepShared = { parked: { count: number }; yielding: Wait[]; failing: () => boolean };

async function runNode<TNode extends BaseNode>(
  node: TNode,
  context: ExecutionContext,
  runner: ActivityRunnerPort<TNode>,
  events: EventEmitterPort,
  executionId: string,
  shared: StepShared,
): Promise<NodeRunResult<TNode>> {
  try {
    const visibleNodeIds = Object.keys(context.nodeOutputs);
    await events.emitEvent(executionId, 'node_started', { config: node.config, visibleNodeIds }, node.id);
    const executed = await runner.executeNode(node, context);
    let result: CompletedNodeExecution;
    if (executed.waiting) {
      if (runner.awaitResolution === undefined) {
        // A runner-level abort, not a node failure: routed around `errorPolicy`, where
        // 'continue' would close the run as completed with the waiting node silently skipped.
        return {
          node,
          message: `Node "${node.id}" returned a waiting result, but this engine adapter does not support waiting nodes`,
          code: 'waiting_unsupported',
          failed: true,
          abort: true,
        };
      }
      if (shared.failing()) return { node, stopped: true };
      const resolved = await parkUntilResolved(
        runner.awaitResolution.bind(runner),
        node.id,
        executed,
        events,
        executionId,
        shared,
      );
      if (resolved === 'stopped') return { node, stopped: true };
      result = resolved;
    } else {
      result = executed;
    }
    // nextPort tells a client which outgoing edges the run took; falsy reads as none, as in isPortRouted.
    const completed: NodeCompletedPayload = result.nextPort
      ? { output: result.output, nextPort: result.nextPort }
      : { output: result.output };
    await events.emitEvent(executionId, 'node_completed', completed, node.id);
    return { node, output: result.output, nextPort: result.nextPort, outcome: result.outcome, failed: false };
  } catch (error) {
    const { message, code, attempt } = extractDeepestError(error);
    const errorPayload: ExecutionErrorPayload['error'] = { message };
    if (code !== undefined) errorPayload.code = code;
    if (attempt !== undefined) errorPayload.attempt = attempt;
    const failed: NodeFailedPayload =
      resolveErrorPolicy(node) === 'errorRoute'
        ? { error: errorPayload, nextPort: RESERVED_ERROR_HANDLE }
        : { error: errorPayload };
    await events.emitEvent(executionId, 'node_failed', failed, node.id);
    return { node, message, code, failed: true };
  }
}

// `parked` is a counter, not a flag: with two nodes parked, the first verdict
// must not flip the run back to 'running'.
async function parkUntilResolved(
  awaitResolution: (nodeId: string, deadline?: WaitingDeadline) => ParkedNode,
  nodeId: string,
  { deadline, yieldsToFailure }: WaitingNodeExecution,
  events: EventEmitterPort,
  executionId: string,
  { parked, yielding, failing }: StepShared,
): Promise<CompletedNodeExecution | 'stopped'> {
  // Registered before it is announced, so a verdict sent on seeing node_waiting is never early.
  const entry = awaitResolution(nodeId, deadline);
  const { dueAt } = entry;
  const yields = yieldsToFailure === true;
  // Only a wait that yields is wrapped: the wrapper settles a tick later, which would reorder any other wait.
  const stoppable = yields ? stoppableWait(entry, yielding) : undefined;
  const outcome: Promise<CompletedNodeExecution | 'stopped'> = stoppable?.outcome ?? entry.resolution;
  // Not awaited when the announcement fails; an unhandled rejection would fail the workflow task.
  outcome.catch(() => {});
  // A failure that landed meanwhile stopped the wait, unless its resolution came first: it settles either way.
  const yielded = (): boolean => yields && failing();
  try {
    await events.emitEvent(executionId, 'node_waiting', dueAt === undefined ? undefined : { dueAt }, nodeId);
  } catch (error) {
    stoppable?.leave();
    // A wait whose adapter answers false already took its verdict: the step completes with it.
    if (yielded() || entry.abandon?.() === false) return await outcome;
    throw error;
  }
  if (yielded()) return await outcome;
  parked.count += 1;
  try {
    if (parked.count === 1) {
      await setAdvisoryStatus(events, executionId, 'waiting');
    }
    // Awaited here, so the step stays in flight until its verdict, its deadline or, if it yields, a fatal failure.
    return await outcome;
  } finally {
    // On rejection too: a failure absorbed by 'continue' must not strand the run in 'waiting'.
    parked.count -= 1;
    if (parked.count === 0) {
      await setAdvisoryStatus(events, executionId, 'running');
    }
  }
}

// Joins `yielding`, which the run's first fatal failure stops; it leaves once its resolution settles.
function stoppableWait(
  entry: ParkedNode,
  yielding: Wait[],
): { outcome: Promise<CompletedNodeExecution | 'stopped'>; leave: () => void } {
  const wait: Wait = { entry, stop: () => {} };
  const leave = (): void => {
    const index = yielding.indexOf(wait);
    if (index !== -1) yielding.splice(index, 1);
  };
  const outcome = new Promise<CompletedNodeExecution | 'stopped'>((resolve, reject) => {
    wait.stop = () => resolve('stopped');
    entry.resolution.then(
      (completion) => {
        leave();
        resolve(completion);
      },
      (error: unknown) => {
        leave();
        reject(error);
      },
    );
  });
  yielding.push(wait);
  return { outcome, leave };
}

// waiting/running are derived, advisory state: a failed write must not cost a run, a park
// or a delivered verdict. Same rationale as the swallowed node_skipped emit above.
async function setAdvisoryStatus(
  events: EventEmitterPort,
  executionId: string,
  status: 'waiting' | 'running',
): Promise<void> {
  try {
    await events.updateStatus(executionId, status);
  } catch {
    // Swallowed on purpose — see above. No logger inside the workflow sandbox.
  }
}

function resolveErrorPolicy(node: BaseNode): NodeErrorPolicy {
  return node.errorPolicy ?? 'fail';
}

// Shape only, never the meaning: a shapeless or blank outcome from unvalidated config counts as
// none, so it cannot hide a dead end behind an empty result.
function declaredOutcome(candidate: unknown): ExecutionOutcome | undefined {
  if (typeof candidate !== 'object' || candidate === null) return undefined;
  const { value, resolvedBy } = candidate as Partial<Record<keyof ExecutionOutcome, unknown>>;
  return isFilled(value) && isFilled(resolvedBy) ? { value, resolvedBy } : undefined;
}

function isFilled(text: unknown): text is string {
  return typeof text === 'string' && text.trim().length > 0;
}

function isEdgeLive(sourceLive: boolean, nextPort: string | undefined, sourceHandle: string | undefined): boolean {
  return sourceLive && isPortRouted(nextPort, sourceHandle);
}

type AdjacencyEntry<TNode extends BaseNode> = {
  node: TNode;
  sourceHandle: string | undefined;
};

function buildAdjacencyMap<TNode extends BaseNode>(
  nodes: TNode[],
  edges: WorkflowEdgeDefinition[],
): Map<string, AdjacencyEntry<TNode>[]> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adjacency = new Map<string, AdjacencyEntry<TNode>[]>();

  for (const edge of edges) {
    const targetNode = nodeMap.get(edge.targetNodeId);
    if (!targetNode) continue;

    const list = adjacency.get(edge.sourceNodeId) ?? [];
    list.push({ node: targetNode, sourceHandle: edge.sourceHandle });
    adjacency.set(edge.sourceNodeId, list);
  }

  return adjacency;
}

function computeInDegrees<TNode extends BaseNode>(
  nodes: TNode[],
  edges: WorkflowEdgeDefinition[],
): Map<string, number> {
  const inDegree = new Map<string, number>();
  for (const node of nodes) inDegree.set(node.id, 0);
  for (const edge of edges) {
    if (inDegree.has(edge.targetNodeId)) {
      inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
    }
  }
  return inDegree;
}

// Per node: every node with a path of edges to it, of any kind, in `nodes` order.
function computeAncestors<TNode extends BaseNode>(
  nodes: TNode[],
  edges: WorkflowEdgeDefinition[],
): Map<string, string[]> {
  const predecessors = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  for (const edge of edges) predecessors.get(edge.targetNodeId)?.push(edge.sourceNodeId);

  const ancestors = new Map<string, string[]>();
  for (const node of nodes) {
    const reached = new Map<string, true>();
    const queue = [...(predecessors.get(node.id) ?? [])];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (reached.has(id)) continue;
      reached.set(id, true);
      queue.push(...(predecessors.get(id) ?? []));
    }
    ancestors.set(
      node.id,
      nodes.filter((candidate) => reached.has(candidate.id)).map((candidate) => candidate.id),
    );
  }
  return ancestors;
}
