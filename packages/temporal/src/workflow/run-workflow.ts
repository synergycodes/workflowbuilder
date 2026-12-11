// Temporal workflow entry. Runs inside the V8 sandbox — only deterministic code
// + proxyActivities allowed. Delegates graph traversal to the pure runGraph from
// execution-core, wiring Temporal proxyActivities as port implementations.
//
// A plugin cannot register this itself: the TypeScript SDK builds the workflow
// bundle from a single module, so the consumer re-exports it from their own
// workflows file. See the package README.
import {
  ApplicationFailure,
  CancellationScope,
  condition,
  defineUpdate,
  isCancellation,
  patched,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';

import { CHANGE_NODE_DEADLINE_UPDATE_NAME, RESOLVE_NODE_UPDATE_NAME } from '../constants';
import type { Activities } from './activities-interface';
import { DEFAULT_DATABASE_ACTIVITY_PROFILE, type NodeActivityProfiles } from './activity-profiles';
import {
  type ActivityRunnerPort,
  type BaseNode,
  type CompletedNodeExecution,
  type EventEmitterPort,
  MAX_DURATION_MS,
  NodeExecutionError,
  type RunGraphOutcome,
  type WorkflowExecutionInput,
  runGraph,
} from './core-contract';
import { validateDeadlineChange } from './deadline-change-validation';
import { abandonWait, waitForVerdictOrDeadline } from './deadline-wait';
import { resolveFromValidatedProfiles, summaryOf } from './node-activity-options';
import { freezeNodeActivityProfiles } from './profile-validation';
import { createSequencedEventEmitter } from './sequenced-event-emitter';
import { type NodeWaitState, validateVerdict } from './verdict-validation';

const databaseActivities = proxyActivities<Pick<Activities, 'emitEvent' | 'updateStatus'>>(
  DEFAULT_DATABASE_ACTIVITY_PROFILE,
);

export type ResolveNodeUpdateInput = {
  nodeId: string;
  resolution: CompletedNodeExecution;
};

// Update-not-signal and the annotation shape: see durable-pause.decision-log.md.
export const resolveNodeUpdate: ReturnType<typeof defineUpdate<void, [ResolveNodeUpdateInput]>> =
  defineUpdate(RESOLVE_NODE_UPDATE_NAME);

export type ChangeNodeDeadlineUpdateInput = { nodeId: string; dueAt: string };
export type ChangeNodeDeadlineUpdateResult = { dueAt: string };

// No patch of its own: its commands appear only in a history that holds the Update (durable-pause.decision-log.md).
export const changeNodeDeadlineUpdate: ReturnType<
  typeof defineUpdate<ChangeNodeDeadlineUpdateResult, [ChangeNodeDeadlineUpdateInput]>
> = defineUpdate(CHANGE_NODE_DEADLINE_UPDATE_NAME);

export type RunWorkflowOptions = {
  nodeActivityProfiles?: NodeActivityProfiles;
};

// Profiles arrive here rather than through plugin options because the TypeScript SDK
// compiles the workflow bundle from the consumer's own workflows module, which the
// worker-side plugin cannot reach into. See the README for the snippet.
export function createRunWorkflow(options: RunWorkflowOptions = {}) {
  const profiles = freezeNodeActivityProfiles(options.nodeActivityProfiles ?? {});

  return async function runWorkflow(input: WorkflowExecutionInput<BaseNode>): Promise<void> {
    // Per-instance: must stay inside the workflow function (durable-pause.decision-log.md).
    // Keyed by node id: a node is scheduled once per run. A rerun that re-parks one needs
    // the key to carry the attempt (follow-up: decision-attempt-in-engine).
    const waits = new Map<string, NodeWaitState>();
    const knownNodes = new Set(input.definition.nodes.map((node) => node.id));
    const events = createSequencedEventEmitter(databaseActivities);

    setHandler(
      resolveNodeUpdate,
      ({ nodeId, resolution }) => {
        waits.set(nodeId, { status: 'resolved', resolution });
      },
      { validator: (verdict) => validateVerdict(verdict, knownNodes, waits) },
    );

    const changeDeadline = async ({ nodeId, dueAt }: ChangeNodeDeadlineUpdateInput) => {
      // Checked again: the step may have closed while an earlier change was being written.
      validateDeadlineChange({ nodeId, dueAt }, knownNodes, waits, Date.now());
      const state = waits.get(nodeId) as { dueAtMs: number; announcedDueAtMs?: number };
      const announcedMs = state.announcedDueAtMs ?? state.dueAtMs;
      const dueAtMs = Date.parse(dueAt);
      const stored = { dueAt: new Date(dueAtMs).toISOString() };
      if (dueAtMs === state.dueAtMs && dueAtMs === announcedMs) return stored;
      waits.set(nodeId, { status: 'waiting', dueAtMs, announcedDueAtMs: announcedMs });
      const previousDueAt = new Date(announcedMs).toISOString();
      await events.emitEvent(input.executionId, 'node_deadline_changed', { ...stored, previousDueAt }, nodeId);
      const current = waits.get(nodeId);
      if (current?.status === 'waiting') waits.set(nodeId, { status: 'waiting', dueAtMs });
      return stored;
    };
    // One change at a time per step, so a resend or a change sent close behind sees whether the write before it landed.
    const deadlineChanges = new Map<string, Promise<unknown>>();

    setHandler(
      changeNodeDeadlineUpdate,
      (change) => {
        const before = deadlineChanges.get(change.nodeId) ?? Promise.resolve();
        const applied = before.catch(() => {}).then(() => changeDeadline(change));
        deadlineChanges.set(change.nodeId, applied);
        return applied;
      },
      { validator: (change) => validateDeadlineChange(change, knownNodes, waits, Date.now()) },
    );

    const runner: ActivityRunnerPort<BaseNode> = {
      // Proxied per call, not once per module: the options depend on the node.
      executeNode: (node, context) => {
        const nodeActivities = proxyActivities<Pick<Activities, 'executeNode'>>(
          resolveFromValidatedProfiles(node, profiles),
        );
        return nodeActivities.executeNode(node, context);
      },
      awaitResolution: (nodeId, deadline) => {
        // Comes from any executor; past the protobuf Duration range the server refuses the timer.
        const afterMs = deadline?.afterMs;
        if (deadline !== undefined && !(typeof afterMs === 'number' && afterMs >= 0 && afterMs <= MAX_DURATION_MS)) {
          throw new NodeExecutionError(
            'deadline_invalid',
            `Node '${nodeId}' has an invalid deadline: ${String(afterMs)} ms is outside 0 to ${MAX_DURATION_MS}`,
          );
        }
        const abandon = () => abandonWait(waits, nodeId);
        if (deadline === undefined) {
          waits.set(nodeId, { status: 'waiting' });
          return { resolution: untilResolved(nodeId), abandon };
        }
        const dueAtMs = Date.now() + deadline.afterMs;
        waits.set(nodeId, { status: 'waiting', dueAtMs });
        const node = input.definition.nodes.find((candidate) => candidate.id === nodeId);
        const summary = node === undefined ? undefined : summaryOf(node);
        const clock = {
          now: () => Date.now(),
          // Named with the step's label in Event History, as its activity is.
          condition: (fn: () => boolean, timeoutMs: number) =>
            summary === undefined ? condition(fn, timeoutMs) : condition(fn, timeoutMs, { summary }),
        };
        return {
          dueAt: new Date(dueAtMs).toISOString(),
          resolution: untilResolved(nodeId, () => waitForVerdictOrDeadline(nodeId, waits, deadline.onExpiry, clock)),
          abandon,
        };
      },
    };

    // Matches by node id, as the deadline wait does: safe only while a step runs once.
    function untilResolved(nodeId: string, deadlineWait?: () => Promise<void>): Promise<CompletedNodeExecution> {
      return (async () => {
        try {
          await deadlineWait?.();
          await condition(() => waits.get(nodeId)?.status === 'resolved');
          // The condition above only unblocks on 'resolved'.
          return (waits.get(nodeId) as Extract<NodeWaitState, { status: 'resolved' }>).resolution;
        } finally {
          if (waits.get(nodeId)?.status === 'waiting') {
            waits.delete(nodeId);
          }
        }
      })();
    }

    return runGraphWith(runner, events, input);
  };
}

// The zero-config workflow, named so Temporal registers it as `runWorkflow`.
export const runWorkflow = createRunWorkflow();

async function runGraphWith(
  runner: ActivityRunnerPort<BaseNode>,
  events: EventEmitterPort,
  input: WorkflowExecutionInput<BaseNode>,
): Promise<void> {
  let outcome: RunGraphOutcome;

  try {
    outcome = await runGraph(input, runner, events, { isPatched: patched });
  } catch (error) {
    if (isCancellation(error)) {
      // Root scope is cancelled — shield cleanup so these activities aren't
      // themselves cancelled before they reach the worker.
      await CancellationScope.nonCancellable(async () => {
        await events.emitEvent(input.executionId, 'execution_cancelled', { reason: 'user_request' });
        await events.updateStatus(input.executionId, 'cancelled');
      });
    }
    throw error;
  }

  // runGraph already emitted execution_failed and wrote the 'failed' status — this check
  // tells Temporal to close the run as Failed rather than Completed. It has to be a
  // TemporalFailure (anything else fails the workflow *task* and retries forever), and
  // non-retryable since replaying a deterministic graph failure would re-run LLM activities.
  //
  // Only 'failed' throws. An 'incomplete' outcome — a branch that routed to a port with
  // nothing wired to it — falls through on purpose: nothing errored, so the Workflow
  // Execution closes as Completed and the run's own 'incomplete' status carries the
  // detail. Do not add it to this check.
  if (outcome.status === 'failed') {
    throw ApplicationFailure.nonRetryable(outcome.error.message, outcome.error.code ?? 'WorkflowExecutionFailed');
  }
}
