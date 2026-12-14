// Branches beside a parked gate. `test/hold` and `test/hold-fail` stay in flight until the test releases them.
import {
  type BaseNode,
  type NodeExecutorRegistry,
  PermanentNodeExecutionError,
  type WorkflowDefinition,
} from '../../src/index';
import type { WaitingDeadline } from '../../src/workflow/core-contract';
import { deadlineGateExecutor, delayExecutor } from './pause-graph';

export type ParallelTestNode =
  | (BaseNode & { type: 'test/step' })
  | (BaseNode & { type: 'test/gate' })
  | (BaseNode & { type: 'test/deadline-gate'; config: WaitingDeadline })
  | (BaseNode & { type: 'test/yielding-gate'; config: WaitingDeadline })
  | (BaseNode & { type: 'test/delay'; config: { afterMs: number } })
  | (BaseNode & { type: 'test/hold' })
  | (BaseNode & { type: 'test/hold-fail' });

export const FAILURE_MESSAGE = 'the held step failed';

// start ─┬─▶ gate ─▶ after
//        └─▶ side ─▶ beyond
export const BRANCH_BESIDE_GATE: WorkflowDefinition<ParallelTestNode> = {
  workflowId: 'branch-beside-gate-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate', type: 'test/gate', config: {} },
    { id: 'after', type: 'test/step', config: {} },
    { id: 'side', type: 'test/step', config: {} },
    { id: 'beyond', type: 'test/step', config: {} },
  ],
  edges: [
    { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
    { id: 'e-gate-after', sourceNodeId: 'gate', targetNodeId: 'after' },
    { id: 'e-start-side', sourceNodeId: 'start', targetNodeId: 'side' },
    { id: 'e-side-beyond', sourceNodeId: 'side', targetNodeId: 'beyond' },
  ],
};

// start ─┬─▶ gate (one-hour deadline)
//        ├─▶ fail
//        └─▶ held
export const FAILURE_BESIDE_GATE: WorkflowDefinition<ParallelTestNode> = {
  workflowId: 'failure-beside-gate-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate', type: 'test/deadline-gate', config: { afterMs: 60 * 60_000, onExpiry: { output: 'expired' } } },
    { id: 'fail', type: 'test/hold-fail', config: {} },
    { id: 'held', type: 'test/hold', config: {} },
  ],
  edges: [
    { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
    { id: 'e-start-fail', sourceNodeId: 'start', targetNodeId: 'fail' },
    { id: 'e-start-held', sourceNodeId: 'start', targetNodeId: 'held' },
  ],
};

// As above, with a gate that yields to the failure.
export const FAILURE_BESIDE_YIELDING_GATE: WorkflowDefinition<ParallelTestNode> = {
  ...FAILURE_BESIDE_GATE,
  workflowId: 'failure-beside-yielding-gate-workflow',
  nodes: FAILURE_BESIDE_GATE.nodes.map((node) =>
    node.type === 'test/deadline-gate' ? { ...node, type: 'test/yielding-gate' } : node,
  ),
};

// start ─┬─▶ delay (one hour)
//        ├─▶ fail
//        └─▶ held
export const FAILURE_BESIDE_DELAY: WorkflowDefinition<ParallelTestNode> = {
  workflowId: 'failure-beside-delay-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'delay', type: 'test/delay', config: { afterMs: 60 * 60_000 } },
    { id: 'fail', type: 'test/hold-fail', config: {} },
    { id: 'held', type: 'test/hold', config: {} },
  ],
  edges: [
    { id: 'e-start-delay', sourceNodeId: 'start', targetNodeId: 'delay' },
    { id: 'e-start-fail', sourceNodeId: 'start', targetNodeId: 'fail' },
    { id: 'e-start-held', sourceNodeId: 'start', targetNodeId: 'held' },
  ],
};

// start ─┬─▶ gate
//        └─▶ held
export const HELD_BESIDE_GATE: WorkflowDefinition<ParallelTestNode> = {
  workflowId: 'held-beside-gate-workflow',
  nodes: [
    { id: 'start', type: 'test/step', role: 'start', config: {} },
    { id: 'gate', type: 'test/gate', config: {} },
    { id: 'held', type: 'test/hold', config: {} },
  ],
  edges: [
    { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
    { id: 'e-start-held', sourceNodeId: 'start', targetNodeId: 'held' },
  ],
};

export type ParallelHarness = {
  executors: NodeExecutorRegistry<ParallelTestNode>;
  releaseHeld: () => void;
  releaseFail: () => void;
};

export function createParallelExecutors(): ParallelHarness {
  let releaseHeld!: () => void;
  let releaseFail!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });
  const failing = new Promise<void>((resolve) => {
    releaseFail = resolve;
  });

  return {
    releaseHeld,
    releaseFail,
    executors: {
      'test/step': (node) => ({ output: { visited: node.id } }),
      'test/gate': () => ({ waiting: true }),
      'test/deadline-gate': deadlineGateExecutor,
      'test/yielding-gate': (node) => ({ waiting: true, yieldsToFailure: true, deadline: node.config }),
      'test/delay': delayExecutor,
      'test/hold': async (node) => {
        await held;
        return { output: { visited: node.id } };
      },
      'test/hold-fail': async () => {
        await failing;
        throw new PermanentNodeExecutionError('held_step_failed', FAILURE_MESSAGE);
      },
    },
  };
}
