// Gate fixtures for the durable-pause tests. Executors record every invocation so
// the restart scenario can assert "downstream runs exactly once" across workers.
import type { BaseNode, NodeExecutor, NodeExecutorRegistry, WorkflowDefinition } from '../../src/index';
import type { WaitingDeadline } from '../../src/workflow/core-contract';
import type { RecordingStore } from './recording-store';

type DeadlineGateNode = BaseNode & { type: 'test/deadline-gate'; config: WaitingDeadline };

type DelayNode = BaseNode & { type: 'test/delay'; config: { afterMs: number } };

export type PauseTestNode =
  | (BaseNode & { type: 'test/step' })
  | (BaseNode & { type: 'test/gate' })
  | DeadlineGateNode
  | DelayNode;

export const deadlineGateExecutor: NodeExecutor<DeadlineGateNode> = (node) => ({
  waiting: true,
  deadline: { afterMs: node.config.afterMs, onExpiry: node.config.onExpiry },
});

// What the execution worker's Delay returns: a wait nobody decides, dropped at a fatal failure, going on by every line.
export const delayExecutor: NodeExecutor<DelayNode> = (node) => ({
  waiting: true,
  yieldsToFailure: true,
  deadline: { afterMs: node.config.afterMs, onExpiry: { output: { resolvedBy: 'timer' } } },
});

// start ─▶ gate ─▶ after
export const SINGLE_GATE_GRAPH: WorkflowDefinition<PauseTestNode> = {
  workflowId: 'pause-test-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate', type: 'test/gate', config: {} },
    { id: 'after', type: 'test/step', config: {} },
  ],
  edges: [
    { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
    { id: 'e-gate-after', sourceNodeId: 'gate', targetNodeId: 'after' },
  ],
};

// start ─▶ gate ─(approved)─▶ after
//
// The one edge is port-tagged, so a verdict has to name `nextPort: 'approved'` to reach
// `after`; the untagged SINGLE_GATE_GRAPH would route there on any verdict.
export const PORT_ROUTED_GRAPH: WorkflowDefinition<PauseTestNode> = {
  workflowId: 'port-routed-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate', type: 'test/gate', config: {} },
    { id: 'after', type: 'test/step', config: {} },
  ],
  edges: [
    { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
    { id: 'e-gate-after', sourceNodeId: 'gate', targetNodeId: 'after', sourceHandle: 'approved' },
  ],
};

// start ─┬─▶ gate-a ──┬─▶ join
//        └─▶ gate-b ──┘
export const TWO_GATES_GRAPH: WorkflowDefinition<PauseTestNode> = {
  workflowId: 'two-gates-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate-a', type: 'test/gate', config: {} },
    { id: 'gate-b', type: 'test/gate', config: {} },
    { id: 'join', type: 'test/step', config: {} },
  ],
  edges: [
    { id: 'e-start-a', sourceNodeId: 'start', targetNodeId: 'gate-a' },
    { id: 'e-start-b', sourceNodeId: 'start', targetNodeId: 'gate-b' },
    { id: 'e-a-join', sourceNodeId: 'gate-a', targetNodeId: 'join' },
    { id: 'e-b-join', sourceNodeId: 'gate-b', targetNodeId: 'join' },
  ],
};

// start ─▶ gate ─(resumed)─▶ after-resume
//               └(expired)─▶ after-expiry
export function deadlineGateGraph(deadline: WaitingDeadline): WorkflowDefinition<PauseTestNode> {
  return {
    workflowId: 'deadline-gate-workflow',
    nodes: [{ id: 'start', type: 'test/step', role: 'start', config: {} }, ...deadlineGate('gate', '', deadline)],
    edges: deadlineGateEdges('gate', ''),
  };
}

// start ─┬─▶ gate-a ─(resumed)─▶ a-after-resume, ─(expired)─▶ a-after-expiry
//        └─▶ gate-b ─(resumed)─▶ b-after-resume, ─(expired)─▶ b-after-expiry
export function twoDeadlineGatesGraph(a: WaitingDeadline, b: WaitingDeadline): WorkflowDefinition<PauseTestNode> {
  return {
    workflowId: 'two-deadline-gates-workflow',
    nodes: [
      { id: 'start', type: 'test/step', role: 'start', config: {} },
      ...deadlineGate('gate-a', 'a-', a),
      ...deadlineGate('gate-b', 'b-', b),
    ],
    edges: [...deadlineGateEdges('gate-a', 'a-'), ...deadlineGateEdges('gate-b', 'b-')],
  };
}

// start ─▶ delay ─▶ after
export function delayGraph(afterMs: number): WorkflowDefinition<PauseTestNode> {
  return {
    workflowId: 'delay-workflow',
    nodes: [
      { id: 'start', type: 'test/step', role: 'start', config: {} },
      { id: 'delay', type: 'test/delay', config: { afterMs } },
      { id: 'after', type: 'test/step', config: {} },
    ],
    edges: [
      { id: 'e-start-delay', sourceNodeId: 'start', targetNodeId: 'delay' },
      { id: 'e-delay-after', sourceNodeId: 'delay', targetNodeId: 'after' },
    ],
  };
}

function deadlineGate(id: string, prefix: string, deadline: WaitingDeadline): PauseTestNode[] {
  return [
    { id, type: 'test/deadline-gate', config: deadline },
    { id: `${prefix}after-resume`, type: 'test/step', config: {} },
    { id: `${prefix}after-expiry`, type: 'test/step', config: {} },
  ];
}

function deadlineGateEdges(id: string, prefix: string): WorkflowDefinition<PauseTestNode>['edges'] {
  return [
    { id: `e-start-${id}`, sourceNodeId: 'start', targetNodeId: id },
    { id: `e-${id}-resume`, sourceNodeId: id, targetNodeId: `${prefix}after-resume`, sourceHandle: 'resumed' },
    { id: `e-${id}-expiry`, sourceNodeId: id, targetNodeId: `${prefix}after-expiry`, sourceHandle: 'expired' },
  ];
}

function noop(): void {}

export type PauseHarness = {
  executors: NodeExecutorRegistry<PauseTestNode>;
  executed: string[];
  inputsSeen: Record<string, Record<string, unknown>>;
  release: () => void;
};

// `holdWaiting` keeps the waiting executor in flight until `release()`.
export function createPauseExecutors(options: { holdWaiting?: boolean } = {}): PauseHarness {
  const executed: string[] = [];
  const inputsSeen: PauseHarness['inputsSeen'] = {};
  let release: () => void = noop;
  const held = options.holdWaiting
    ? new Promise<void>((resolve) => {
        release = resolve;
      })
    : Promise.resolve();

  return {
    executed,
    inputsSeen,
    release: () => release(),
    executors: {
      'test/step': (node, context) => {
        executed.push(node.id);
        inputsSeen[node.id] = { ...context.nodeOutputs };
        return { output: { visited: node.id } };
      },
      'test/gate': async (node) => {
        executed.push(node.id);
        await held;
        return { waiting: true };
      },
      'test/deadline-gate': (node, context) => {
        executed.push(node.id);
        return deadlineGateExecutor(node, context);
      },
      'test/delay': (node, context) => {
        executed.push(node.id);
        return delayExecutor(node, context);
      },
    },
  };
}

export type HeldAnnouncement = { store: RecordingStore; release: () => void };

// Keeps the node_waiting activity in flight after the event is recorded, until `release()`,
// so a verdict can reach the workflow before that activity has returned.
export function holdAnnouncement(store: RecordingStore, nodeId: string): HeldAnnouncement {
  let release: () => void = noop;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  return {
    release: () => release(),
    store: {
      ...store,
      async emitExecutionEvent(executionId, sequence, type, payload, eventNodeId) {
        await store.emitExecutionEvent(executionId, sequence, type, payload, eventNodeId);
        if (type === 'node_waiting' && eventNodeId === nodeId) await held;
      },
    },
  };
}
