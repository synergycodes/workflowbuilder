// One scenario per path through the sandbox code; each gets its own committed history
// under ../replay/histories/. ../replay/README.md says what each protects.
import { WorkflowFailedError, type WorkflowHandle } from '@temporalio/client';

import {
  type BaseNode,
  type NodeExecutorRegistry,
  PermanentNodeExecutionError,
  type WorkflowDefinition,
} from '../../src/index';
import { changeNodeDeadlineUpdate, resolveNodeUpdate } from '../../src/workflow/index';
import { waitUntil } from './helpers';
import {
  type PauseTestNode,
  SINGLE_GATE_GRAPH,
  TWO_GATES_GRAPH,
  deadlineGateExecutor,
  deadlineGateGraph,
  delayExecutor,
  delayGraph,
} from './pause-graph';
import type { RecordingStore } from './recording-store';

export type ReplayScenarioNode =
  | (BaseNode & { type: 'test/step' })
  | (BaseNode & { type: 'test/fail' })
  | (BaseNode & { type: 'test/route' })
  | (BaseNode & { type: 'test/block' })
  | PauseTestNode;

type ActivityCounts = { executeNode: number; emitEvent: number; updateStatus: number };

type WorkflowCloseAttributes =
  | 'workflowExecutionCompletedEventAttributes'
  | 'workflowExecutionFailedEventAttributes'
  | 'workflowExecutionCanceledEventAttributes';

export type ReplayScenario = {
  name: string;
  graph: WorkflowDefinition<ReplayScenarioNode>;
  terminalEvent: string;
  // Every status write in order; the last one is the terminal write.
  statuses: string[];
  terminalErrorMessage?: string;
  closeAttributes: WorkflowCloseAttributes;
  expectedActivities: ActivityCounts;
  // Keyed by node id, so the assertion does not depend on the order siblings finish in.
  // Every node in the graph needs an entry; one that never ran gets an empty list.
  nodeEvents: Record<string, string[]>;
  // Executors and the driver are built together, per run, so a scenario can share
  // run-local state between them (the blocked node the cancel scenario releases). The
  // driver also sees the store, which is where a parked run announces it can take a verdict.
  stage(): {
    executors: NodeExecutorRegistry<ReplayScenarioNode>;
    drive(handle: WorkflowHandle, store: RecordingStore): Promise<void>;
  };
};

const UNWIRED_PORT = 'no';

const executors: NodeExecutorRegistry<ReplayScenarioNode> = {
  'test/step': (node, context) => ({ output: { visited: node.id, after: Object.keys(context.nodeOutputs).sort() } }),
  'test/fail': () => {
    throw new PermanentNodeExecutionError('replay_fixture_failure', 'fails on purpose');
  },
  'test/route': () => ({ output: null, nextPort: UNWIRED_PORT }),
  'test/block': () => {
    throw new Error('test/block is staged by the scenario that uses it');
  },
  'test/gate': () => ({ waiting: true }),
  'test/deadline-gate': deadlineGateExecutor,
  'test/delay': delayExecutor,
};

// How a run ended is asserted from the store and the history, not from the result — but
// only the run's own failure is swallowed, so a client or connection fault surfaces here
// instead of as a puzzling assertion later. A cancelled run also arrives as this class.
async function settle(handle: WorkflowHandle): Promise<void> {
  try {
    await handle.result();
  } catch (error) {
    if (!(error instanceof WorkflowFailedError)) throw error;
  }
}

const PARKED_NODE_EVENTS = {
  start: ['node_started', 'node_completed'],
  gate: ['node_started', 'node_waiting', 'node_completed'],
  after: ['node_started', 'node_completed'],
};

async function deliverVerdict(handle: WorkflowHandle, store: RecordingStore): Promise<void> {
  // The status is written after the workflow accepts verdicts for the node, so a
  // verdict sent now cannot arrive too early.
  await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
  await handle.executeUpdate(resolveNodeUpdate, {
    args: [{ nodeId: 'gate', resolution: { output: 'approved' } }],
  });
  await settle(handle);
}

const ROUTE_EXPIRY = { output: { expired: true, resolvedBy: 'timer' }, nextPort: 'expired' };

// The deadline scenarios park once and resume, so they write the same activities.
const DEADLINE_SCENARIO: Pick<ReplayScenario, 'terminalEvent' | 'statuses' | 'closeAttributes' | 'expectedActivities'> =
  {
    terminalEvent: 'execution_completed',
    statuses: ['running', 'waiting', 'running', 'completed'],
    closeAttributes: 'workflowExecutionCompletedEventAttributes',
    expectedActivities: { executeNode: 3, emitEvent: 10, updateStatus: 4 },
  };

const DEADLINE_EXPIRED: ReplayScenario = {
  // start ─▶ gate ─(resumed)─▶ after-resume   No verdict comes: the timer fires after 1 s and
  //               └(expired)─▶ after-expiry   the node completes onto the expiry port.
  ...DEADLINE_SCENARIO,
  name: 'deadline-expired',
  graph: deadlineGateGraph({ afterMs: 1000, onExpiry: ROUTE_EXPIRY }),
  nodeEvents: {
    start: ['node_started', 'node_completed'],
    gate: ['node_started', 'node_waiting', 'node_completed'],
    'after-resume': ['node_skipped'],
    'after-expiry': ['node_started', 'node_completed'],
  },
  stage: () => ({ executors, drive: settle }),
};

const DEADLINE_VERDICT_FIRST: ReplayScenario = {
  // start ─▶ gate ─(resumed)─▶ after-resume   A verdict comes long before the one-hour deadline,
  //               └(expired)─▶ after-expiry   so the timer is cancelled and never fires.
  ...DEADLINE_SCENARIO,
  name: 'deadline-verdict-first',
  graph: deadlineGateGraph({ afterMs: 60 * 60_000, onExpiry: ROUTE_EXPIRY }),
  nodeEvents: {
    start: ['node_started', 'node_completed'],
    gate: ['node_started', 'node_waiting', 'node_completed'],
    'after-resume': ['node_started', 'node_completed'],
    'after-expiry': ['node_skipped'],
  },
  stage: () => ({
    executors,
    drive: async (handle, store) => {
      await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
      await handle.executeUpdate(resolveNodeUpdate, {
        args: [{ nodeId: 'gate', resolution: { output: 'resumed', nextPort: 'resumed' } }],
      });
      await settle(handle);
    },
  }),
};

const DEADLINE_CHANGED: ReplayScenario = {
  // start ─▶ gate ─(resumed)─▶ after-resume   The 2 s deadline is moved 1 s later while the node
  //               └(expired)─▶ after-expiry   waits: the first timer is cancelled and the second fires.
  ...DEADLINE_SCENARIO,
  name: 'deadline-changed',
  graph: deadlineGateGraph({ afterMs: 2000, onExpiry: ROUTE_EXPIRY }),
  expectedActivities: { ...DEADLINE_SCENARIO.expectedActivities, emitEvent: 11 },
  nodeEvents: {
    start: ['node_started', 'node_completed'],
    gate: ['node_started', 'node_waiting', 'node_deadline_changed', 'node_completed'],
    'after-resume': ['node_skipped'],
    'after-expiry': ['node_started', 'node_completed'],
  },
  stage: () => ({
    executors,
    drive: async (handle, store) => {
      await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
      const waiting = store.events.find((event) => event.type === 'node_waiting')?.payload as { dueAt: string };
      const dueAt = new Date(Date.parse(waiting.dueAt) + 1000).toISOString();
      await handle.executeUpdate(changeNodeDeadlineUpdate, { args: [{ nodeId: 'gate', dueAt }] });
      await settle(handle);
    },
  }),
};

const DELAY: ReplayScenario = {
  // start ─▶ delay ─▶ after   Nobody acts on the Delay: its 1 s timer fires and the run goes on.
  ...DEADLINE_SCENARIO,
  name: 'delay',
  graph: delayGraph(1000),
  expectedActivities: { ...DEADLINE_SCENARIO.expectedActivities, emitEvent: 9 },
  nodeEvents: {
    start: ['node_started', 'node_completed'],
    delay: ['node_started', 'node_waiting', 'node_completed'],
    after: ['node_started', 'node_completed'],
  },
  stage: () => ({ executors, drive: settle }),
};

const BRANCH_BESIDE_PARK: ReplayScenario = {
  // start ─┬─▶ gate ─▶ after   side and beyond run beside gate; the verdict comes only
  //        └─▶ side ─▶ beyond  once beyond has completed.
  name: 'branch-beside-park',
  graph: {
    workflowId: 'replay-branch-beside-park',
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
  },
  terminalEvent: 'execution_completed',
  statuses: ['running', 'waiting', 'running', 'completed'],
  closeAttributes: 'workflowExecutionCompletedEventAttributes',
  expectedActivities: { executeNode: 5, emitEvent: 13, updateStatus: 4 },
  nodeEvents: {
    ...PARKED_NODE_EVENTS,
    side: ['node_started', 'node_completed'],
    beyond: ['node_started', 'node_completed'],
  },
  stage: () => ({
    executors,
    drive: async (handle, store) => {
      await waitUntil(
        () => store.events.some((event) => event.type === 'node_completed' && event.nodeId === 'beyond'),
        'beyond completed',
      );
      await deliverVerdict(handle, store);
    },
  }),
};

const FATAL_BESIDE_PARK: ReplayScenario = {
  // start ─┬─▶ gate   gate parks with a one-hour deadline; fail is held until then and throws:
  //        └─▶ fail   gate still takes its verdict, nothing propagates, and the run fails.
  name: 'fatal-beside-park',
  graph: {
    workflowId: 'replay-fatal-beside-park',
    nodes: [
      { id: 'start', type: 'test/step', role: 'start', config: {} },
      { id: 'gate', type: 'test/deadline-gate', config: { afterMs: 60 * 60_000, onExpiry: { output: 'expired' } } },
      { id: 'fail', type: 'test/block', config: {} },
    ],
    edges: [
      { id: 'e-start-gate', sourceNodeId: 'start', targetNodeId: 'gate' },
      { id: 'e-start-fail', sourceNodeId: 'start', targetNodeId: 'fail' },
    ],
  },
  terminalEvent: 'execution_failed',
  statuses: ['running', 'waiting', 'running', 'failed'],
  terminalErrorMessage: 'fails on purpose',
  closeAttributes: 'workflowExecutionFailedEventAttributes',
  expectedActivities: { executeNode: 3, emitEvent: 9, updateStatus: 4 },
  nodeEvents: {
    start: ['node_started', 'node_completed'],
    gate: ['node_started', 'node_waiting', 'node_completed'],
    fail: ['node_started', 'node_failed'],
  },
  stage: () => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));

    return {
      executors: {
        ...executors,
        'test/block': async () => {
          await released;
          throw new PermanentNodeExecutionError('replay_fixture_failure', 'fails on purpose');
        },
      },
      drive: async (handle, store) => {
        // Released in any case: worker shutdown waits for the held activity.
        try {
          await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
        } finally {
          release();
        }
        await waitUntil(
          () => store.events.some((event) => event.type === 'node_failed' && event.nodeId === 'fail'),
          'fail failed',
        );
        await deliverVerdict(handle, store);
      },
    };
  },
};

export const REPLAY_SCENARIOS: ReplayScenario[] = [
  {
    // start ─┬─▶ left ──┬─▶ join   The fan-out is the point: it is the only shape that
    //        └─▶ right ─┘          puts two commands in one workflow task.
    name: 'parallel-wave',
    graph: {
      workflowId: 'replay-test-workflow',
      nodes: [
        { id: 'start', type: 'test/step', role: 'start', config: { label: 'start' } },
        { id: 'left', type: 'test/step', config: { label: 'left' } },
        { id: 'right', type: 'test/step', config: { label: 'right' } },
        { id: 'join', type: 'test/step', config: { label: 'join' } },
      ],
      edges: [
        { id: 'e-start-left', sourceNodeId: 'start', targetNodeId: 'left' },
        { id: 'e-start-right', sourceNodeId: 'start', targetNodeId: 'right' },
        { id: 'e-left-join', sourceNodeId: 'left', targetNodeId: 'join' },
        { id: 'e-right-join', sourceNodeId: 'right', targetNodeId: 'join' },
      ],
    },
    terminalEvent: 'execution_completed',
    statuses: ['running', 'completed'],
    closeAttributes: 'workflowExecutionCompletedEventAttributes',
    expectedActivities: { executeNode: 4, emitEvent: 10, updateStatus: 2 },
    nodeEvents: {
      start: ['node_started', 'node_completed'],
      left: ['node_started', 'node_completed'],
      right: ['node_started', 'node_completed'],
      join: ['node_started', 'node_completed'],
    },
    stage: () => ({ executors, drive: settle }),
  },
  {
    // start ─┬─▶ fail ────┬─▶ join   fail throws under the default policy: the wave
    //        └─▶ sibling ─┘          still finishes, join is never reached, no skips.
    name: 'fail-policy',
    graph: {
      workflowId: 'replay-fail-policy',
      nodes: [
        { id: 'start', type: 'test/step', role: 'start', config: {} },
        { id: 'fail', type: 'test/fail', config: {} },
        { id: 'sibling', type: 'test/step', config: {} },
        { id: 'join', type: 'test/step', config: {} },
      ],
      edges: [
        { id: 'e-start-fail', sourceNodeId: 'start', targetNodeId: 'fail' },
        { id: 'e-start-sibling', sourceNodeId: 'start', targetNodeId: 'sibling' },
        { id: 'e-fail-join', sourceNodeId: 'fail', targetNodeId: 'join' },
        { id: 'e-sibling-join', sourceNodeId: 'sibling', targetNodeId: 'join' },
      ],
    },
    terminalEvent: 'execution_failed',
    statuses: ['running', 'failed'],
    terminalErrorMessage: 'fails on purpose',
    closeAttributes: 'workflowExecutionFailedEventAttributes',
    expectedActivities: { executeNode: 3, emitEvent: 8, updateStatus: 2 },
    // join is never reached under the fail policy, so it owes no event at all.
    nodeEvents: {
      start: ['node_started', 'node_completed'],
      fail: ['node_started', 'node_failed'],
      sibling: ['node_started', 'node_completed'],
      join: [],
    },
    stage: () => ({ executors, drive: settle }),
  },
  {
    // start ─▶ route ─[yes]─▶ taken   route names the 'no' port, which has no edge:
    //                                 taken is skipped and the run closes incomplete.
    name: 'incomplete-branch',
    graph: {
      workflowId: 'replay-incomplete-branch',
      nodes: [
        { id: 'start', type: 'test/step', role: 'start', config: {} },
        { id: 'route', type: 'test/route', config: {} },
        { id: 'taken', type: 'test/step', config: {} },
      ],
      edges: [
        { id: 'e-start-route', sourceNodeId: 'start', targetNodeId: 'route' },
        { id: 'e-route-taken', sourceNodeId: 'route', targetNodeId: 'taken', sourceHandle: 'yes' },
      ],
    },
    terminalEvent: 'execution_incomplete',
    statuses: ['running', 'incomplete'],
    closeAttributes: 'workflowExecutionCompletedEventAttributes',
    expectedActivities: { executeNode: 2, emitEvent: 7, updateStatus: 2 },
    nodeEvents: {
      start: ['node_started', 'node_completed'],
      route: ['node_started', 'node_completed'],
      taken: ['node_skipped'],
    },
    stage: () => ({ executors, drive: settle }),
  },
  {
    // start ─▶ block   block parks until released; the driver cancels the run while it
    //                  is in flight, then lets it finish so the worker can drain.
    name: 'cancel-mid-run',
    graph: {
      workflowId: 'replay-cancel-mid-run',
      nodes: [
        { id: 'start', type: 'test/step', role: 'start', config: {} },
        { id: 'block', type: 'test/block', config: {} },
      ],
      edges: [{ id: 'e-start-block', sourceNodeId: 'start', targetNodeId: 'block' }],
    },
    terminalEvent: 'execution_cancelled',
    statuses: ['running', 'cancelled'],
    closeAttributes: 'workflowExecutionCanceledEventAttributes',
    expectedActivities: { executeNode: 2, emitEvent: 5, updateStatus: 2 },
    // block is cancelled in flight, so it starts and never completes.
    nodeEvents: { start: ['node_started', 'node_completed'], block: ['node_started'] },
    stage: () => {
      let reached!: () => void;
      let release!: () => void;
      const blockReached = new Promise<void>((resolve) => (reached = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));

      return {
        executors: {
          ...executors,
          'test/block': async () => {
            reached();
            await released;
            return { output: null };
          },
        },
        drive: async (handle) => {
          await blockReached;
          await handle.cancel();
          await settle(handle);
          // Released only now, so the cancel is recorded with the activity still open. The
          // late completion then meets a closed run; Temporal core logs that as a single
          // "Activity not found on completion" warning, which is expected here.
          release();
        },
      };
    },
  },
  {
    // start ─▶ gate ─▶ after   The middle node parks the run. The driver waits for the
    //                          `waiting` status, delivers a verdict and lets the run finish.
    name: 'parked-decision',
    graph: SINGLE_GATE_GRAPH,
    terminalEvent: 'execution_completed',
    statuses: ['running', 'waiting', 'running', 'completed'],
    closeAttributes: 'workflowExecutionCompletedEventAttributes',
    // The usual pair per node plus one node_waiting; one status write per transition.
    expectedActivities: { executeNode: 3, emitEvent: 9, updateStatus: 4 },
    nodeEvents: PARKED_NODE_EVENTS,
    stage: () => ({ executors, drive: deliverVerdict }),
  },
  {
    // start ─┬─▶ gate-a ─┬─▶ join   Both nodes park in one wave and take their verdicts one after the
    //        └─▶ gate-b ─┘          other: the first resumes its node while the second still waits.
    name: 'parked-pair',
    graph: TWO_GATES_GRAPH,
    terminalEvent: 'execution_completed',
    // One waiting/running pair for both parks: the first verdict must not flip the run back to running.
    statuses: ['running', 'waiting', 'running', 'completed'],
    closeAttributes: 'workflowExecutionCompletedEventAttributes',
    expectedActivities: { executeNode: 4, emitEvent: 12, updateStatus: 4 },
    nodeEvents: {
      start: ['node_started', 'node_completed'],
      'gate-a': ['node_started', 'node_waiting', 'node_completed'],
      'gate-b': ['node_started', 'node_waiting', 'node_completed'],
      join: ['node_started', 'node_completed'],
    },
    stage: () => ({
      executors,
      drive: async (handle, store) => {
        const waiting = () => store.events.filter((event) => event.type === 'node_waiting').length;
        await waitUntil(() => waiting() === 2, 'both nodes waiting');
        await handle.executeUpdate(resolveNodeUpdate, {
          args: [{ nodeId: 'gate-a', resolution: { output: 'a-verdict' } }],
        });
        // The second verdict waits for the first node to complete, so the recording holds a resumed
        // node beside a parked one.
        await waitUntil(
          () => store.events.some((event) => event.type === 'node_completed' && event.nodeId === 'gate-a'),
          'the first node resumed',
        );
        await handle.executeUpdate(resolveNodeUpdate, {
          args: [{ nodeId: 'gate-b', resolution: { output: 'b-verdict' } }],
        });
        await settle(handle);
      },
    }),
  },
  DEADLINE_EXPIRED,
  DEADLINE_VERDICT_FIRST,
  DEADLINE_CHANGED,
  DELAY,
  FATAL_BESIDE_PARK,
  BRANCH_BESIDE_PARK,
];
