import { describe, expect, it } from 'vitest';

import type { ExecutionOutcome } from '@workflow-builder/types/workflow-execution/execution-events';
import type {
  BaseNode,
  WorkflowDefinition,
  WorkflowEdgeDefinition,
} from '@workflow-builder/types/workflow-execution/execution-model';

import { NodeExecutionError } from './errors';
import { runGraph } from './graph-runner';
import type { ActivityRunnerPort, CompletedNodeExecution } from './ports/activity-runner.port';
import type { EventEmitterPort } from './ports/event-emitter.port';
import type { WorkflowExecutionInput } from './ports/workflow-engine.port';

// Replay determinism is verified by running the same graph N times against
// identical deterministic mocks and asserting that every observable call to
// the runner's ports comes out byte-equivalent across runs.
//
// What this catches: any non-determinism the runner introduces itself —
// Date.now(), Math.random(), Promise.race ordering, accidental Set traversal,
// re-ordered Map iteration. Each of those would diverge between runs even
// without Temporal in the loop.
//
// What this does NOT catch: replay against a stored Temporal history with a
// different worker version. That is a separate (heavier) test path; see
// `replay-audit.md` for the rationale on why we chose this lighter form.

type TestNode = BaseNode & { type: 'test/node' };

type Behavior = {
  output?: unknown;
  nextPort?: string;
  outcome?: ExecutionOutcome;
  throws?: { message: string; code?: string };
  relays?: { message: string; classification: 'permanent' | 'transient'; code: string; attempt: number };
  waits?: true;
};

type EventCall = { type: string; nodeId?: string; payload?: unknown };
type StatusCall = { status: string; errorMessage?: string; outcome?: ExecutionOutcome };

type RunRecord = {
  activityCallOrder: string[];
  waitCalls: unknown[][];
  events: EventCall[];
  statuses: StatusCall[];
};

// Build a fresh pair of ports for each run. The behaviors map is the same
// across runs so the activity outputs are byte-equivalent — any divergence
// in the recorded sequence below points squarely at the runner.
function makePorts(behaviors: Record<string, Behavior>): {
  runner: ActivityRunnerPort<TestNode>;
  events: EventEmitterPort;
  record: RunRecord;
} {
  const record: RunRecord = { activityCallOrder: [], waitCalls: [], events: [], statuses: [] };

  const runner: ActivityRunnerPort<TestNode> = {
    async executeNode(node) {
      record.activityCallOrder.push(node.id);
      const b = behaviors[node.id];
      if (b?.throws) {
        if (b.throws.code !== undefined) throw new NodeExecutionError(b.throws.code, b.throws.message);
        throw new Error(b.throws.message);
      }
      if (b?.relays) {
        const { message, classification, code, attempt } = b.relays;
        const failure = Object.assign(new Error(message), {
          details: [{ wbNodeError: 1, classification, code, attempt }],
        });
        throw new Error('Activity task failed', { cause: failure });
      }
      if (b?.waits) return { waiting: true };
      return { output: b?.output ?? `out-${node.id}`, nextPort: b?.nextPort, outcome: b?.outcome };
    },
    awaitResolution(nodeId) {
      record.waitCalls.push(['await', nodeId]);
      // A later macrotask: the verdict lands after everything that does not wait has run.
      const resolution = new Promise<CompletedNodeExecution>((resolve) => {
        setTimeout(() => resolve({ output: `verdict-${nodeId}` }), 0);
      });
      const abandon = (): boolean => {
        record.waitCalls.push(['abandon', nodeId]);
        return true;
      };
      return { resolution, abandon };
    },
  };

  const events: EventEmitterPort = {
    async emitEvent(_executionId, type, payload, nodeId) {
      record.events.push({ type, nodeId, payload });
    },
    async updateStatus(_executionId, status, errorMessage, outcome) {
      record.statuses.push({ status, errorMessage, outcome });
    },
  };

  return { runner, events, record };
}

function trigger(id: string): TestNode {
  return { id, type: 'test/node', config: {} };
}

function start(id: string): TestNode {
  return { id, type: 'test/node', config: {}, role: 'start' };
}

function edge(id: string, source: string, target: string, sourceHandle?: string): WorkflowEdgeDefinition {
  return { id, sourceNodeId: source, targetNodeId: target, sourceHandle };
}

function makeInput(nodes: TestNode[], edges: WorkflowEdgeDefinition[]): WorkflowExecutionInput<TestNode> {
  const definition: WorkflowDefinition<TestNode> = { workflowId: 'wf-1', nodes, edges };
  return {
    workflowId: 'wf-1',
    executionId: 'exec-1',
    definition,
    triggerPayload: {},
    variables: {},
    global: {},
  };
}

// Repeat the run N times. Returns N records to compare for equivalence.
async function runNTimes(
  input: WorkflowExecutionInput<TestNode>,
  behaviors: Record<string, Behavior>,
  n: number,
): Promise<RunRecord[]> {
  const records: RunRecord[] = [];
  for (let index = 0; index < n; index++) {
    const { runner, events, record } = makePorts(behaviors);
    await runGraph(input, runner, events);
    records.push(record);
  }
  return records;
}

// JSON-stringify gives us byte-equivalence over the recorded shape — easier
// to surface in a failed assertion than a deep-equal that hides which key
// drifted across runs.
function fingerprint(record: RunRecord): string {
  return JSON.stringify(record);
}

function expectAllRunsIdentical(records: RunRecord[]): void {
  const first = fingerprint(records[0]!);
  for (let index = 1; index < records.length; index++) {
    expect(fingerprint(records[index]!), `run ${index} diverged from run 0`).toBe(first);
  }
}

function visibleNodeIds(record: RunRecord, nodeId: string): string[] {
  const started = record.events.find((event) => event.type === 'node_started' && event.nodeId === nodeId);
  return (started?.payload as { visibleNodeIds: string[] }).visibleNodeIds;
}

const RUNS = 10;

describe('runGraph — replay determinism (re-execution equivalence)', () => {
  it('linear A→B→C — every run produces the same activity order, events, statuses', async () => {
    const input = makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]);

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);

    // Sanity: the recorded order is the expected one — not "always the same
    // but always wrong" because of a shared bug.
    expect(records[0]!.activityCallOrder).toEqual(['A', 'B', 'C']);
    expect(records[0]!.statuses.at(-1)?.status).toBe('completed');
  });

  it('fan-out A→{B,C} — concurrent siblings give the same call sequence across runs', async () => {
    const input = makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]);

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);

    // Steps made ready by one completion start in the order `propagate` lists them,
    // which follows definition.edges — deterministic.
    expect(records[0]!.activityCallOrder).toEqual(['A', 'B', 'C']);
  });

  it('diamond A→{B,C}→D — fan-in join sees both upstreams in deterministic order', async () => {
    const input = makeInput(
      [start('A'), trigger('B'), trigger('C'), trigger('D')],
      [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
    );

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);
    expect(records[0]!.activityCallOrder.at(-1)).toBe('D');
  });

  it('decision routing — pruned branch is consistently skipped, never alternately taken', async () => {
    // The pruning decision in `propagate` comes from `nextPort` (data) and
    // `sourceHandle` (data) — both injected, no randomness possible. Pin it.
    const input = makeInput(
      [start('D'), trigger('B'), trigger('C')],
      [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y')],
    );

    const records = await runNTimes(input, { D: { output: { matchedBranch: 'X' }, nextPort: 'X' } }, RUNS);
    expectAllRunsIdentical(records);
    expect(records[0]!.activityCallOrder).toEqual(['D', 'B']);
  });

  it('node_skipped — several skips from one completion keep the same order and reasons', async () => {
    // The one event a skipped node ever emits, so its position and payload are all a
    // replay has to compare. Emission order comes from `propagate`'s breadth-first walk
    // over the dead subtree, seeded from `definition.edges` order — a switch to a Set
    // would re-order these without changing anything else the runner records.
    const input = makeInput(
      [start('D'), trigger('Live'), trigger('C1'), trigger('C2'), trigger('C1prime')],
      [
        edge('e1', 'D', 'Live', 'X'),
        edge('e2', 'D', 'C1', 'Y'),
        edge('e3', 'D', 'C2', 'Z'),
        edge('e4', 'C1', 'C1prime'),
      ],
    );

    const records = await runNTimes(input, { D: { output: 'd', nextPort: 'X' } }, RUNS);
    expectAllRunsIdentical(records);

    expect(records[0]!.events.filter((event) => event.type === 'node_skipped')).toEqual([
      { type: 'node_skipped', nodeId: 'C1', payload: { reason: 'branch_not_taken' } },
      { type: 'node_skipped', nodeId: 'C2', payload: { reason: 'branch_not_taken' } },
      { type: 'node_skipped', nodeId: 'C1prime', payload: { reason: 'upstream_skipped' } },
    ]);
  });

  it('a fatal failure beside a sibling — the tail is stable for a fixed order of settling', async () => {
    // D settles before C, so its skip and the step it made ready land before execution_failed,
    // which the SSE drain treats as terminal.
    const input = makeInput(
      [start('A'), trigger('D'), trigger('C'), trigger('L'), trigger('M')],
      [edge('e1', 'A', 'D'), edge('e2', 'A', 'C'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Y')],
    );

    const records = await runNTimes(
      input,
      { D: { output: 'd', nextPort: 'X' }, C: { throws: { message: 'hard' } } },
      RUNS,
    );
    expectAllRunsIdentical(records);

    expect(records[0]!.events.map((event) => `${event.type}:${event.nodeId ?? '-'}`).slice(-2)).toEqual([
      'node_completed:L',
      'execution_failed:-',
    ]);
    expect(records[0]!.statuses.at(-1)?.status).toBe('failed');
  });

  it('dead ends — the terminal incomplete payload is identical across runs', async () => {
    // `deadEnds` ships as one payload in definition.nodes order. An accidental Set, or a
    // list in completion order, would re-order it without changing any other recorded call.
    const input = makeInput(
      [start('S'), trigger('D1'), trigger('D2'), trigger('Live')],
      [edge('e1', 'S', 'D1'), edge('e2', 'S', 'D2'), edge('e3', 'S', 'Live')],
    );

    const records = await runNTimes(
      input,
      { D1: { output: 'd1', nextPort: 'gone-1' }, D2: { output: 'd2', nextPort: 'gone-2' } },
      RUNS,
    );
    expectAllRunsIdentical(records);

    expect(records[0]!.events.at(-1)).toEqual({
      type: 'execution_incomplete',
      nodeId: undefined,
      payload: {
        deadEnds: [
          { nodeId: 'D1', port: 'gone-1' },
          { nodeId: 'D2', port: 'gone-2' },
        ],
      },
    });
    expect(records[0]!.statuses.at(-1)?.status).toBe('incomplete');
  });

  it('outcomes: the terminal completed payload is identical across runs', async () => {
    // The outcome of the step earliest in definition.nodes is the run's. A Set, or a pick by
    // completion order, would let the recorded node flip between runs without changing any
    // other recorded call.
    const input = makeInput([start('S'), trigger('D1'), trigger('D2')], [edge('e1', 'S', 'D1'), edge('e2', 'S', 'D2')]);

    const records = await runNTimes(
      input,
      {
        D1: { output: 'd1', nextPort: 'gone-1', outcome: { value: 'rejected', resolvedBy: 'human' } },
        D2: { output: 'd2', nextPort: 'gone-2', outcome: { value: 'escalated', resolvedBy: 'policy' } },
      },
      RUNS,
    );
    expectAllRunsIdentical(records);

    expect(records[0]!.events.at(-1)).toEqual({
      type: 'execution_completed',
      nodeId: undefined,
      payload: { outcome: { value: 'rejected', resolvedBy: 'human', nodeId: 'D1' } },
    });
    expect(records[0]!.statuses.at(-1)).toEqual({
      status: 'completed',
      errorMessage: undefined,
      outcome: { value: 'rejected', resolvedBy: 'human' },
    });
  });

  it('node failure — failure path is deterministic too (same error code, same event sequence)', async () => {
    // The catch branch builds errorPayload from the thrown error. Across
    // replays the activity returns the same error (cached in history), so
    // the same payload must surface. Pin it.
    const input = makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]);

    const records = await runNTimes(input, { B: { throws: { message: 'slow down', code: 'rate_limited' } } }, RUNS);
    expectAllRunsIdentical(records);

    const nodeFailed = records[0]!.events.find((event) => event.type === 'node_failed' && event.nodeId === 'B');
    expect(nodeFailed?.payload).toEqual({ error: { message: 'slow down', code: 'rate_limited' } });
    expect(records[0]!.statuses.at(-1)?.status).toBe('failed');
  });

  it('classified failure — the attempt count in the payload is stable across runs', async () => {
    // History replays the same failure, so the payload (key order included) must match byte for byte.
    const input = makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]);

    const records = await runNTimes(
      input,
      {
        B: { relays: { message: 'LLM call timed out', classification: 'transient', code: 'llm_timeout', attempt: 2 } },
      },
      RUNS,
    );
    expectAllRunsIdentical(records);

    const nodeFailed = records[0]!.events.find((event) => event.type === 'node_failed' && event.nodeId === 'B');
    expect(nodeFailed?.payload).toEqual({
      error: { message: 'LLM call timed out', code: 'llm_timeout', attempt: 2 },
    });
  });

  it('stalled cycle — execution_failed event payload is identical across runs', async () => {
    // Stall detection iterates `state.pendingPredecessors` (a Map). Map
    // iteration order is spec-deterministic, but a future regression that
    // switched to Set or to Object.keys (no longer Map) could re-order the
    // stalled-nodes list and change the message. Pin both.
    const input = makeInput(
      [start('A'), trigger('B'), trigger('C')],
      [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'B')],
    );

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);

    const failed = records[0]!.events.find((event) => event.type === 'execution_failed');
    expect((failed?.payload as { error: { message: string } } | undefined)?.error.message).toMatch(/Workflow stalled/);
  });

  it('asymmetric fan-in — depth-mismatched join waits for both, every run', async () => {
    // The scheduler's job is exactly this case (B depth 1, Aprime depth 2,
    // join at C). Replay determinism here doubles as a regression pin for
    // the scheduling algorithm. S fans out to the two legs, since a second
    // root is no longer a legal shape.
    const input = makeInput(
      [start('S'), trigger('A'), trigger('Aprime'), trigger('B'), trigger('C')],
      [
        edge('e1', 'S', 'A'),
        edge('e2', 'A', 'Aprime'),
        edge('e3', 'Aprime', 'C'),
        edge('e4', 'S', 'B'),
        edge('e5', 'B', 'C'),
      ],
    );

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);
    expect(records[0]!.activityCallOrder.at(-1)).toBe('C');
  });

  it('a join — visibleNodeIds follows definition.nodes order, not edge order', async () => {
    // `nodes` lists B before A while the edges reach A first, so an order taken from the
    // edges or from completions would spell the expectation below ['S', 'A', 'B'].
    const input = makeInput(
      [start('S'), trigger('B'), trigger('A'), trigger('J')],
      [edge('e1', 'S', 'A'), edge('e2', 'S', 'B'), edge('e3', 'A', 'J'), edge('e4', 'B', 'J')],
    );

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);
    expect(visibleNodeIds(records[0]!, 'J')).toEqual(['S', 'B', 'A']);
  });

  it('integer-like node ids — Object.keys puts them ahead of the rest, every run', async () => {
    // A node id is an unconstrained string, so '2' and '10' are legal. Object.keys hoists
    // them out of insertion order, ascending numerically, ahead of every other key.
    const input = makeInput(
      [start('S'), trigger('10'), trigger('2'), trigger('J')],
      [edge('e1', 'S', '10'), edge('e2', 'S', '2'), edge('e3', '10', 'J'), edge('e4', '2', 'J')],
    );

    const records = await runNTimes(input, {}, RUNS);
    expectAllRunsIdentical(records);
    expect(visibleNodeIds(records[0]!, 'J')).toEqual(['2', '10', 'S']);
  });

  it('a parked step with a branch beside it: the port-call sequence is identical across runs', async () => {
    const input = makeInput(
      [start('A'), trigger('B'), trigger('C'), trigger('D'), trigger('E')],
      [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'E')],
    );

    const records = await runNTimes(input, { B: { waits: true } }, RUNS);
    expectAllRunsIdentical(records);
    expect(records[0]!.activityCallOrder).toEqual(['A', 'B', 'C', 'E', 'D']);
    expect(records[0]!.statuses.at(-1)?.status).toBe('completed');
  });

  it('a fatal failure beside two parked steps: both still take their verdicts, identically across runs', async () => {
    const input = makeInput(
      [start('A'), trigger('B'), trigger('C'), trigger('D')],
      [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'A', 'D')],
    );

    const records = await runNTimes(
      input,
      { B: { waits: true }, C: { waits: true }, D: { throws: { message: 'hard' } } },
      RUNS,
    );
    expectAllRunsIdentical(records);
    expect(records[0]!.waitCalls).toEqual([
      ['await', 'B'],
      ['await', 'C'],
    ]);
    expect(records[0]!.events.filter((event) => event.type === 'node_completed').map((event) => event.nodeId)).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(records[0]!.statuses.at(-1)?.status).toBe('failed');
  });
});
