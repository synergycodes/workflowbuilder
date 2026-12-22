import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import type { ExecutionOutcome } from '@workflow-builder/types/workflow-execution/execution-events';
import type {
  BaseNode,
  NodeErrorPolicy,
  WorkflowDefinition,
  WorkflowEdgeDefinition,
} from '@workflow-builder/types/workflow-execution/execution-model';

import { NodeExecutionError, PermanentNodeExecutionError } from './errors';
import { runGraph } from './graph-runner';
import type { ActivityRunnerPort, CompletedNodeExecution, WaitingDeadline } from './ports/activity-runner.port';
import type { EventEmitterPort } from './ports/event-emitter.port';
import type { PatchId, VersioningPort } from './ports/versioning.port';
import type { WorkflowExecutionInput } from './ports/workflow-engine.port';
import { reconstructNodeInputs } from './reconstruct-node-inputs';
import { REDACTED } from './redact';

// Generic test node — graph-runner is product-agnostic, so the test stays
// agnostic too. `type` and `config` are carried through but never read.
type TestNode = BaseNode & { type: 'test/node' };

// ---- helpers ----------------------------------------------------------------

type NodeBehavior = {
  output?: unknown;
  nextPort?: string;
  outcome?: ExecutionOutcome;
  throws?: string;
  waits?: true;
  yields?: true;
  deadline?: WaitingDeadline;
  holds?: true;
};

function makeRunner(behaviors: Record<string, NodeBehavior> = {}): {
  port: ActivityRunnerPort<TestNode>;
  callOrder: string[];
  contexts: Record<string, Record<string, unknown>>;
  release: (nodeId: string) => void;
} {
  const callOrder: string[] = [];
  const contexts: Record<string, Record<string, unknown>> = {};
  const held = new Map<string, () => void>();
  return {
    callOrder,
    contexts,
    port: {
      async executeNode(node, context) {
        callOrder.push(node.id);
        contexts[node.id] = { ...context.nodeOutputs };
        const b = behaviors[node.id];
        if (b?.holds) {
          await new Promise<void>((resolve) => {
            held.set(node.id, resolve);
          });
        }
        if (b?.throws) throw new Error(b.throws);
        if (b?.waits) return { waiting: true, deadline: b.deadline, ...(b.yields && { yieldsToFailure: true }) };
        return { output: b?.output ?? `out-${node.id}`, nextPort: b?.nextPort, outcome: b?.outcome };
      },
    },
    release(nodeId) {
      const resume = held.get(nodeId);
      if (!resume) throw new Error(`no held step ${nodeId}`);
      held.delete(nodeId);
      resume();
    },
  };
}

type PendingWait = { resolve: (completion: CompletedNodeExecution) => void; reject: (error: unknown) => void };

// makeRunner plus an `awaitResolution` port: observe parks via `whenParked`,
// deliver verdicts via `resolveGate`. Registers synchronously, as the port requires.
function makeGatedRunner(
  behaviors: Record<string, NodeBehavior> = {},
  {
    dueAt,
    keepsResolved = [],
    withoutAbandon,
  }: { dueAt?: string; keepsResolved?: string[]; withoutAbandon?: true } = {},
): {
  port: ActivityRunnerPort<TestNode>;
  awaitCalls: unknown[][];
  abandonCalls: string[];
  abandoned: string[];
  callOrder: string[];
  contexts: Record<string, Record<string, unknown>>;
  parkedIds: () => string[];
  whenParked: (count: number) => Promise<void>;
  resolveGate: (nodeId: string, completion: CompletedNodeExecution) => void;
  rejectWait: (nodeId: string, error: unknown) => void;
  release: (nodeId: string) => void;
} {
  const base = makeRunner(behaviors);
  const awaitCalls: unknown[][] = [];
  const abandonCalls: string[] = [];
  const abandoned: string[] = [];
  const pending = new Map<string, PendingWait>();
  const watchers = new Set<{ count: number; notify: () => void }>();
  return {
    callOrder: base.callOrder,
    contexts: base.contexts,
    release: base.release,
    awaitCalls,
    abandonCalls,
    abandoned,
    port: {
      executeNode: base.port.executeNode,
      awaitResolution(nodeId, deadline) {
        awaitCalls.push([nodeId, deadline]);
        const resolution = new Promise<CompletedNodeExecution>((resolve, reject) => {
          pending.set(nodeId, { resolve, reject });
          for (const watcher of watchers) {
            if (pending.size >= watcher.count) {
              watchers.delete(watcher);
              watcher.notify();
            }
          }
        });
        if (withoutAbandon) return { dueAt, resolution };
        const abandon = (): boolean => {
          abandonCalls.push(nodeId);
          if (keepsResolved.includes(nodeId) || !pending.delete(nodeId)) return false;
          abandoned.push(nodeId);
          return true;
        };
        return { dueAt, resolution, abandon };
      },
    },
    parkedIds: () => [...pending.keys()],
    // Registered and announced: the node_waiting emit and the status write have settled too.
    async whenParked(count) {
      await new Promise<void>((notify) => {
        if (pending.size >= count) notify();
        else watchers.add({ count, notify });
      });
      await flush();
    },
    resolveGate(nodeId, completion) {
      const wait = pending.get(nodeId);
      if (!wait) throw new Error(`no registered wait for ${nodeId}`);
      pending.delete(nodeId);
      wait.resolve(completion);
    },
    rejectWait(nodeId, error) {
      const wait = pending.get(nodeId);
      if (!wait) throw new Error(`no registered wait for ${nodeId}`);
      pending.delete(nodeId);
      wait.reject(error);
    },
  };
}

// Lets everything already unblocked (verdict continuations, absorbed failures) settle.
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// The run's outcome once everything already unblocked has settled, or 'open' while it still runs.
async function outcomeAfterFlush<T>(run: Promise<T>): Promise<T | 'open'> {
  let outcome: T | 'open' = 'open';
  void run.then((value) => {
    outcome = value;
  });
  await flush();
  return outcome;
}

type EventCall = { type: string; nodeId?: string; payload?: unknown };
type StatusCall = { status: string; errorMessage?: string; outcome?: ExecutionOutcome };

type EmitFailure = { type: string; nodeId?: string; message: string };

function makeEvents(
  failOn?: EmitFailure,
  failStatus?: { status: string; message: string },
): {
  port: EventEmitterPort;
  events: EventCall[];
  statuses: StatusCall[];
} {
  const events: EventCall[] = [];
  const statuses: StatusCall[] = [];
  return {
    events,
    statuses,
    port: {
      async emitEvent(_executionId, type, payload, nodeId) {
        events.push({ type, nodeId, payload });
        if (failOn && failOn.type === type && failOn.nodeId === nodeId) {
          throw new Error(failOn.message);
        }
      },
      async updateStatus(_executionId, status, errorMessage, outcome) {
        statuses.push({ status, errorMessage, outcome });
        if (failStatus && failStatus.status === status) {
          throw new Error(failStatus.message);
        }
      },
    },
  };
}

function trigger(id: string, errorPolicy?: NodeErrorPolicy): TestNode {
  return errorPolicy === undefined
    ? { id, type: 'test/node', config: {} }
    : { id, type: 'test/node', config: {}, errorPolicy };
}

function start(id: string, errorPolicy?: NodeErrorPolicy): TestNode {
  return errorPolicy === undefined
    ? { id, type: 'test/node', config: {}, role: 'start' }
    : { id, type: 'test/node', config: {}, role: 'start', errorPolicy };
}

function edge(id: string, source: string, target: string, sourceHandle?: string): WorkflowEdgeDefinition {
  return { id, sourceNodeId: source, targetNodeId: target, sourceHandle };
}

function skipsFrom(events: EventCall[]): { nodeId: string | undefined; reason: unknown }[] {
  return events
    .filter((event) => event.type === 'node_skipped')
    .map((event) => ({ nodeId: event.nodeId, reason: (event.payload as { reason: string }).reason }));
}

function startedPayload(events: EventCall[], nodeId: string): unknown {
  return events.find((event) => event.type === 'node_started' && event.nodeId === nodeId)?.payload;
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

// ---- tests ------------------------------------------------------------------

describe('runGraph — topological scheduling', () => {
  it('linear A→B→C runs in order, propagates outputs', async () => {
    const runner = makeRunner({
      A: { output: 'a-result' },
      B: { output: 'b-result' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B', 'C']);
    expect(runner.contexts.B).toEqual({ A: 'a-result' });
    expect(runner.contexts.C).toEqual({ A: 'a-result', B: 'b-result' });
    expect(events.statuses.at(-1)).toEqual({ status: 'completed', errorMessage: undefined });
    expect(outcome).toEqual({ status: 'completed' });
  });

  it('fan-out A→{B,C} runs B and C side by side', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      events.port,
    );

    // A first; B and C concurrent so order between them isn't fixed, but both
    // see A's output and neither sees the other's
    expect(runner.callOrder[0]).toBe('A');
    expect(runner.callOrder.slice(1).sort()).toEqual(['B', 'C']);
    expect(runner.contexts.B).toEqual({ A: 'out-A' });
    expect(runner.contexts.C).toEqual({ A: 'out-A' });
  });

  it('diamond A→{B,C}→D — D runs after BOTH B and C with both outputs visible', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );

    // D is the last to execute and sees both B and C in its context
    expect(runner.callOrder.at(-1)).toBe('D');
    expect(runner.contexts.D).toEqual({ A: 'out-A', B: 'out-B', C: 'out-C' });
    // D appears once in the call list, not twice (no duplicate scheduling)
    expect(runner.callOrder.filter((id) => id === 'D')).toHaveLength(1);
  });

  it('asymmetric fan-in S→A→Aprime→C, S→B→C — C waits for BOTH', async () => {
    // The canonical fan-in bug: from the start, B is depth 1 and Aprime is depth 2.
    // Old BFS scheduled C in wave 2 alongside Aprime → C ran without nodeOutputs[Aprime].
    // New algorithm: C waits until BOTH B and Aprime complete.
    //
    // The asymmetry used to come from B being a second root. With exactly one start
    // required, S fans out to the two legs of differing depth instead — same shape
    // for the scheduler, one legal entrypoint.
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('S'), trigger('A'), trigger('Aprime'), trigger('B'), trigger('C')],
        [
          edge('e1', 'S', 'A'),
          edge('e2', 'A', 'Aprime'),
          edge('e3', 'Aprime', 'C'),
          edge('e4', 'S', 'B'),
          edge('e5', 'B', 'C'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder.at(-1)).toBe('C');
    // Both Aprime AND B must precede C in the call order
    const indexC = runner.callOrder.indexOf('C');
    const indexAprime = runner.callOrder.indexOf('Aprime');
    const indexB = runner.callOrder.indexOf('B');
    expect(indexAprime).toBeLessThan(indexC);
    expect(indexB).toBeLessThan(indexC);
    // C sees both upstreams in nodeOutputs
    expect(runner.contexts.C).toEqual({ S: 'out-S', A: 'out-A', Aprime: 'out-Aprime', B: 'out-B' });
  });

  it('decision routing — node reachable only via pruned branch is skipped and reported', async () => {
    // D is a decision picking branch X. C is reachable only via Y → must be skipped.
    const runner = makeRunner({
      D: { output: { matchedBranch: 'X' }, nextPort: 'X' },
    });
    const events = makeEvents();

    await runGraph(
      makeInput([start('D'), trigger('B'), trigger('C')], [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D', 'B']);
    // C never ran, but the run says so out loud rather than leaving it indistinguishable
    // from a node still pending. D ran and chose another handle → branch_not_taken.
    expect(events.events.some((event) => event.type === 'node_started' && event.nodeId === 'C')).toBe(false);
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'C', reason: 'branch_not_taken' }]);
    // Graph still completes successfully
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it('node_skipped follows the completion that pruned it, before anything that completion made ready starts', async () => {
    // Ordering is the contract a log panel renders against: the skip must read as a
    // consequence of D's completion, not arrive interleaved with B's execution.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' } });
    const events = makeEvents();

    await runGraph(
      makeInput([start('D'), trigger('B'), trigger('C')], [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y')]),
      runner.port,
      events.port,
    );

    expect(events.events.map((event) => `${event.type}:${event.nodeId ?? '-'}`)).toEqual([
      'execution_started:-',
      'node_started:D',
      'node_completed:D',
      'node_skipped:C',
      'node_started:B',
      'node_completed:B',
      'execution_completed:-',
    ]);
  });

  it('decision-pruned fan-in — join executes with only the live predecessor', async () => {
    // D picks X → B runs, C is skipped. E joins B and C — should run with only B's output.
    const runner = makeRunner({
      D: { output: 'd', nextPort: 'X' },
    });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C'), trigger('E')],
        [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y'), edge('e3', 'B', 'E'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D', 'B', 'E']);
    expect(runner.contexts.E).toEqual({ D: 'd', B: 'out-B' });
  });

  it('reports the port each node left through, so a client can tell a taken edge from a pruned one', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, F: { throws: 'boom' }, C: { throws: 'soft' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('F', 'errorRoute'), trigger('R'), trigger('C', 'continue'), trigger('E')],
        [
          edge('e1', 'D', 'B', 'X'),
          edge('e2', 'D', 'E', 'Y'),
          edge('e3', 'B', 'F'),
          edge('e4', 'F', 'R', 'errorRoute'),
          edge('e5', 'R', 'C'),
          edge('e6', 'C', 'E'),
        ],
      ),
      runner.port,
      events.port,
    );

    const payloadOf = (type: string, nodeId: string) =>
      events.events.find((event) => event.type === type && event.nodeId === nodeId)?.payload;
    expect(payloadOf('node_completed', 'D')).toEqual({ output: 'd', nextPort: 'X' });
    expect(payloadOf('node_completed', 'B')).toEqual({ output: 'out-B' });
    expect(payloadOf('node_failed', 'F')).toEqual({ error: { message: 'boom' }, nextPort: 'errorRoute' });
    expect(payloadOf('node_failed', 'C')).toEqual({ error: { message: 'soft' } });
    expect(payloadOf('node_failed', 'C')).not.toHaveProperty('nextPort');
  });

  it('skip propagates transitively — pruned branch with downstream chain stays dormant', async () => {
    // D picks X. C and C' are both reachable only via Y. Both must be skipped, even
    // though C' has incoming edge from C (its predecessor is also in the dead branch).
    const runner = makeRunner({
      D: { output: 'd', nextPort: 'X' },
    });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C'), trigger('Cprime'), trigger('E')],
        [
          edge('e1', 'D', 'B', 'X'),
          edge('e2', 'D', 'C', 'Y'),
          edge('e3', 'C', 'Cprime'),
          edge('e4', 'B', 'E'),
          edge('e5', 'Cprime', 'E'),
        ],
      ),
      runner.port,
      events.port,
    );

    // Only D, B, and E execute
    expect(runner.callOrder.sort()).toEqual(['B', 'D', 'E']);
    expect(runner.contexts.E).toEqual({ D: 'd', B: 'out-B' });
    // C is the head of the dead branch (D ran, chose X); Cprime is deeper inside it.
    expect(skipsFrom(events.events)).toEqual([
      { nodeId: 'C', reason: 'branch_not_taken' },
      { nodeId: 'Cprime', reason: 'upstream_skipped' },
    ]);
  });

  it("skip reason ignores the order a join's predecessors resolve in", async () => {
    // J joins two dead edges of different kinds: C→J (C was itself skipped) resolves
    // first, then B→J (B ran and routed to K instead). One live-but-pruned incoming
    // edge is enough, so J reports branch_not_taken regardless of which edge lands
    // last — a "whichever predecessor resolved last wins" rule would call it
    // upstream_skipped here.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, B: { output: 'b', nextPort: 'P' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C'), trigger('J'), trigger('K')],
        [
          edge('e1', 'D', 'B', 'X'),
          edge('e2', 'D', 'C', 'Y'),
          edge('e3', 'C', 'J'),
          edge('e4', 'B', 'J', 'Q'),
          edge('e5', 'B', 'K', 'P'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D', 'B', 'K']);
    expect(skipsFrom(events.events)).toEqual([
      { nodeId: 'C', reason: 'branch_not_taken' },
      { nodeId: 'J', reason: 'branch_not_taken' },
    ]);
  });

  it('failure short-circuits the graph — emits execution_failed and stops', async () => {
    const runner = makeRunner({
      B: { throws: 'boom' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    // A runs, B fails, C never starts
    expect(runner.callOrder).toEqual(['A', 'B']);
    const failedEvent = events.events.find((event) => event.type === 'execution_failed');
    expect(failedEvent).toBeDefined();
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'boom' });
    expect(outcome).toEqual({ status: 'failed', error: { message: 'boom' } });
  });

  it('a graph rejected by the start-node rule fails the run before any node executes', async () => {
    // The rule itself — missing start, duplicate starts, an edge back into the start,
    // orphans — is covered in resolve-start-node.test.ts. What matters here is the
    // wiring: a rejected graph fails the execution, reports the reason, and runs
    // nothing. Orphan is the motivating shape: its only edge was deleted, so inferring
    // roots from in-degree would run it in wave 1 with no upstream output and still
    // feed its result downstream.
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('T'), trigger('A'), trigger('Orphan')], [edge('e1', 'T', 'A')]),
      runner.port,
      events.port,
    );

    const message = 'Workflow has orphaned nodes (no incoming edge and not a start node): Orphan';
    expect(outcome).toEqual({ status: 'failed', error: { message } });
    expect(runner.callOrder).toEqual([]);
    expect(events.events.map((event) => event.type)).toEqual(['execution_started', 'execution_failed']);
    // No node can run, so the run never reports running and the store stamps no start.
    expect(events.statuses).toEqual([{ status: 'failed', errorMessage: message }]);
  });

  it('cycle reachable from an entrypoint fails the workflow with a stalled-node message', async () => {
    // A is an entrypoint; B and C form a cycle (B→C, C→B). Neither's pending
    // counter reaches 0 because they're each other's predecessors, so neither
    // executes. The post-loop stall check catches this and fails the workflow
    // with a message naming the stuck nodes — instead of silently completing
    // with parts of the graph never run.
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C')],
        [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'B')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A']);
    const failedEvent = events.events.find((event) => event.type === 'execution_failed');
    expect(failedEvent?.payload).toEqual({
      error: { message: expect.stringContaining('Workflow stalled') },
    });
    expect(outcome.status).toBe('failed');
    expect(events.statuses.at(-1)?.status).toBe('failed');
    expect(events.statuses.at(-1)?.errorMessage).toContain('B');
    expect(events.statuses.at(-1)?.errorMessage).toContain('C');
  });

  it('NodeExecutionError thrown by an executor — code propagated into node_failed payload', async () => {
    // The runner's catch must forward an executor's structured code into the
    // node_failed event's error payload (the existing ExecutionErrorPayload
    // already declares `code?: string` — this test pins down that wiring).
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node) {
        if (node.id === 'D') {
          throw new NodeExecutionError('test_unclassified', 'Unclassified failure');
        }
        return { output: `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('D')], [edge('e1', 'A', 'D')]), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed' && event.nodeId === 'D');
    expect(nodeFailed?.payload).toEqual({
      error: { message: 'Unclassified failure', code: 'test_unclassified' },
    });

    expect(events.events.some((event) => event.type === 'execution_failed')).toBe(true);
    expect(events.statuses.at(-1)).toEqual({
      status: 'failed',
      errorMessage: 'Unclassified failure',
    });
  });

  it('plain Error thrown by an executor — no code field in node_failed payload', async () => {
    // Counterpart to the previous test: confirms code is *only* emitted when
    // the executor specifically throws NodeExecutionError. Plain Error keeps
    // the current shape — message-only — so existing consumers don't break.
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node) {
        if (node.id === 'B') throw new Error('boom');
        return { output: `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed' && event.nodeId === 'B');
    expect(nodeFailed?.payload).toEqual({ error: { message: 'boom' } });
  });

  it('classified failure relayed by an engine — code and attempt land in node_failed payload', async () => {
    // Past the boundary the class is gone; code and attempt survive as plain data.
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node) {
        if (node.id === 'B') {
          const failure = Object.assign(new Error('LLM call timed out'), {
            details: [{ wbNodeError: 1, classification: 'transient', code: 'llm_timeout', attempt: 2 }],
          });
          throw new Error('Activity task failed', { cause: failure });
        }
        return { output: `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed' && event.nodeId === 'B');
    expect(nodeFailed?.payload).toEqual({
      error: { message: 'LLM call timed out', code: 'llm_timeout', attempt: 2 },
    });
  });

  it('wrapped error (Error.cause chain) — surfaces the root cause, not the wrapper', async () => {
    // Pin: the Temporal adapter (and any other middleware that wraps activity
    // throws) presents the runner with an outer Error whose `.message` is a
    // generic wrapper ("Activity task failed") and the actual reason in
    // `.cause`. Returning the wrapper message hides every real failure
    // ("Malformed template reference: …", LLM rate-limited, DB timeout)
    // behind the same opaque string. The runner must walk the chain.
    const wrapped = new Error('Activity task failed', {
      cause: new PermanentNodeExecutionError('template_malformed', 'Malformed template reference: {{nodes.foo?bar}}'),
    });
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node) {
        if (node.id === 'B') throw wrapped;
        return { output: `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed' && event.nodeId === 'B');
    expect(nodeFailed?.payload).toEqual({
      error: { message: 'Malformed template reference: {{nodes.foo?bar}}', code: 'template_malformed' },
    });
    expect(events.statuses.at(-1)?.errorMessage).toBe('Malformed template reference: {{nodes.foo?bar}}');
  });

  it('deeply nested Error.cause chain — walks to the deepest cause', async () => {
    // Two levels of wrapping (e.g. Temporal ActivityFailure → ApplicationFailure
    // → original Error). Walk should not stop at the first hop.
    const inner = new Error('rate limit exceeded');
    const middle = new Error('LLM call failed', { cause: inner });
    const outer = new Error('Activity task failed', { cause: middle });

    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode() {
        throw outer;
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A')], []), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed');
    expect(nodeFailed?.payload).toEqual({ error: { message: 'rate limit exceeded' } });
  });

  it('cyclic Error.cause chain — terminates instead of hanging', async () => {
    // The chain walker must not trust adapter code to produce acyclic causes.
    // A middleware that re-throws with `cause: originalError` while the
    // original already references the wrapper produces a cycle, and an
    // unbounded `while (current.cause) current = current.cause` would spin
    // forever — fatal inside the Temporal sandbox, where it would also
    // hang every replay. A bounded walk (depth cap) keeps the runner
    // responsive even under buggy adapter wiring.
    const outer = new Error('Activity task failed') as Error & { cause?: unknown };
    const inner = new Error('inner cause') as Error & { cause?: unknown };
    outer.cause = inner;
    inner.cause = outer;

    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode() {
        throw outer;
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A')], []), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed');
    expect(nodeFailed).toBeDefined();
    // The exact message after a cycle is implementation-defined (whichever
    // node we were on when the cap tripped). What matters: the run terminates
    // and emits `node_failed` with one of the two messages in the cycle.
    const message = (nodeFailed?.payload as { error: { message: string } }).error.message;
    expect(['Activity task failed', 'inner cause']).toContain(message);
  }, 2000);

  it('NodeExecutionError code survives wrapping in a generic Error', async () => {
    // If the original throw was a structured NodeExecutionError but a wrapper
    // re-throws as plain Error with `cause`, the code should still surface so
    // downstream consumers can branch on it.
    const original = new NodeExecutionError('rate_limited', 'slow down, partner');
    const wrapped = new Error('Activity task failed', { cause: original });

    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode() {
        throw wrapped;
      },
    };
    const events = makeEvents();

    await runGraph(makeInput([start('A')], []), runner, events.port);

    const nodeFailed = events.events.find((event) => event.type === 'node_failed');
    expect(nodeFailed?.payload).toEqual({
      error: { message: 'slow down, partner', code: 'rate_limited' },
    });
  });
});

// `runGraph` is re-exported from `./workflow`, which is the sandbox-safe entry
// imported by Temporal workflow code. Anything non-deterministic inside the
// runner — `new Date()`, `Math.random()`, console writes routed through
// `createConsoleLogger` — poisons history replay. These pins guard the
// decision to keep the runner observability-free except for `EventEmitterPort`.
describe('runGraph — replay safety (sandbox-safe)', () => {
  let consoleSpies: Record<'debug' | 'info' | 'warn' | 'error', ReturnType<typeof vi.spyOn>>;

  beforeEach(() => {
    consoleSpies = {
      debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
      info: vi.spyOn(console, 'info').mockImplementation(() => {}),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
      error: vi.spyOn(console, 'error').mockImplementation(() => {}),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function expectNoConsoleWrites(): void {
    expect(consoleSpies.debug).not.toHaveBeenCalled();
    expect(consoleSpies.info).not.toHaveBeenCalled();
    expect(consoleSpies.warn).not.toHaveBeenCalled();
    expect(consoleSpies.error).not.toHaveBeenCalled();
  }

  it('takes four ports and no logger — adding `logger?` would silently break replay', () => {
    // Type-level pin: optionals don't bump `Function.prototype.length`, so only the tuple
    // shape catches a logger slipped in as a 5th param or in place of the versioning port.
    expectTypeOf<Parameters<typeof runGraph>['length']>().toEqualTypeOf<3 | 4>();
    expectTypeOf<Parameters<typeof runGraph>[3]>().toEqualTypeOf<VersioningPort | undefined>();
    expectTypeOf<keyof VersioningPort>().toEqualTypeOf<'isPatched'>();
  });

  it('a successful multi-node run writes nothing to console', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      events.port,
    );

    expect(events.statuses.at(-1)?.status).toBe('completed');
    expectNoConsoleWrites();
  });

  it('a node failure writes nothing to console — failure flows only through events', async () => {
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, events.port);

    expect(events.statuses.at(-1)?.status).toBe('failed');
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(true);
    expectNoConsoleWrites();
  });

  it('a swallowed node_skipped emit failure writes nothing to console', async () => {
    // The catch around the skip emit is the one place tempted into a console.warn.
    // Inside the sandbox that would poison replay, so the failure stays silent.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' } });
    const events = makeEvents({ type: 'node_skipped', nodeId: 'C', message: 'events table unreachable' });

    await runGraph(
      makeInput([start('D'), trigger('B'), trigger('C')], [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y')]),
      runner.port,
      events.port,
    );

    expect(events.statuses.at(-1)?.status).toBe('completed');
    expectNoConsoleWrites();
  });

  it('a stalled run (cycle) writes nothing to console — stall surfaces via execution_failed event', async () => {
    // B↔C cycle reachable from A. Runner can't drain it; the post-loop stall
    // check fires and emits execution_failed via EventEmitterPort — no console.
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C')],
        [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'B')],
      ),
      runner.port,
      events.port,
    );

    const failedEvent = events.events.find((event) => event.type === 'execution_failed');
    expect(failedEvent?.payload).toEqual({
      error: { message: expect.stringContaining('Workflow stalled') },
    });
    expectNoConsoleWrites();
  });

  it('a missing start node writes nothing to console — surfaces via execution_failed event', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([trigger('A'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(outcome.status).toBe('failed');
    const failedEvent = events.events.find((event) => event.type === 'execution_failed');
    expect(failedEvent?.payload).toEqual({
      error: { message: 'Workflow has no start node: exactly one node must be marked as the start node' },
    });
    expectNoConsoleWrites();
  });
});

describe('runGraph — errorPolicy', () => {
  it('a failing node_started is a step failure — node_failed is emitted and the node never runs', async () => {
    const runner = makeRunner();
    const events = makeEvents({ type: 'node_started', nodeId: 'B', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    // B's executor is never reached, but the failure is reported as B's.
    expect(runner.callOrder).toEqual(['A']);
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(true);
    expect(outcome).toEqual({ status: 'failed', error: { message: 'events table unreachable' } });
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'events table unreachable' });
  });

  it("a failing node_started honors 'continue' — downstream still runs", async () => {
    const runner = makeRunner();
    const events = makeEvents({ type: 'node_started', nodeId: 'B', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B', 'continue'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'C']);
    expect(runner.contexts.C).toEqual({ A: 'out-A', B: { error: { message: 'events table unreachable' } } });
    expect(outcome).toEqual({ status: 'completed' });
  });

  it("a failing node_started honors 'errorRoute' — the error branch fires", async () => {
    const runner = makeRunner();
    const events = makeEvents({ type: 'node_started', nodeId: 'B', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput(
        [start('A'), trigger('B', 'errorRoute'), trigger('Recover'), trigger('Success')],
        [edge('e1', 'A', 'B'), edge('e2', 'B', 'Recover', 'errorRoute'), edge('e3', 'B', 'Success')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'Recover']);
    expect(outcome).toEqual({ status: 'completed' });
  });

  it("'fail' set explicitly behaves like the default — aborts the workflow", async () => {
    // Regression pin: making the policy explicit must not change behavior.
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(
      makeInput([start('A'), trigger('B', 'fail'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'boom' });
  });

  it("'continue' absorbs the error — downstream runs and sees { error } in nodeOutputs", async () => {
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B', 'continue'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B', 'C']);
    expect(runner.contexts.C).toEqual({ A: 'out-A', B: { error: { message: 'boom' } } });
    // node_failed for B was emitted, execution itself completed.
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(true);
    expect(events.statuses.at(-1)?.status).toBe('completed');
    expect(outcome).toEqual({ status: 'completed' });
  });

  it("'continue' preserves NodeExecutionError code in the absorbed output", async () => {
    const contexts: Record<string, Record<string, unknown>> = {};
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node, context) {
        contexts[node.id] = { ...context.nodeOutputs };
        if (node.id === 'B') throw new NodeExecutionError('rate_limited', 'slow down');
        return { output: `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(
      makeInput([start('A'), trigger('B', 'continue'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner,
      events.port,
    );

    // The downstream node sees the structured code, not just the message.
    expect(contexts.C).toEqual({ A: 'out-A', B: { error: { message: 'slow down', code: 'rate_limited' } } });
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it("'errorRoute' follows only the 'errorRoute' source handle — success branch is skipped", async () => {
    // B fails with errorRoute: edges with sourceHandle === 'errorRoute' are alive,
    // every other handle is pruned via the standard skip-propagation path.
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('A'), trigger('B', 'errorRoute'), trigger('Success'), trigger('Recovery')],
        [edge('e1', 'A', 'B'), edge('e2', 'B', 'Success', 'success'), edge('e3', 'B', 'Recovery', 'errorRoute')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B', 'Recovery']);
    expect(events.events.some((event) => event.type === 'node_started' && event.nodeId === 'Success')).toBe(false);
    // B ran (and failed) before routing to the error handle, so the pruned success
    // branch is a branch not taken — not an upstream skip.
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'Success', reason: 'branch_not_taken' }]);
    expect(runner.contexts.Recovery).toEqual({ A: 'out-A', B: { error: { message: 'boom' } } });
    expect(events.statuses.at(-1)?.status).toBe('completed');
    expect(outcome).toEqual({ status: 'completed' });
  });

  it("'errorRoute' — skip propagates transitively through the dead success branch", async () => {
    // B fails with errorRoute; only Recovery (via 'errorRoute') runs. Success and its
    // downstream Success' are both skipped. Recovery's downstream still runs.
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [
          start('A'),
          trigger('B', 'errorRoute'),
          trigger('Success'),
          trigger('SuccessPrime'),
          trigger('Recovery'),
          trigger('Done'),
        ],
        [
          edge('e1', 'A', 'B'),
          edge('e2', 'B', 'Success', 'success'),
          edge('e3', 'Success', 'SuccessPrime'),
          edge('e4', 'B', 'Recovery', 'errorRoute'),
          edge('e5', 'Recovery', 'Done'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B', 'Recovery', 'Done']);
    expect(skipsFrom(events.events)).toEqual([
      { nodeId: 'Success', reason: 'branch_not_taken' },
      { nodeId: 'SuccessPrime', reason: 'upstream_skipped' },
    ]);
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it("'continue' in a diamond — join sees the failed branch's error alongside the live one", async () => {
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B', 'continue'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder.at(-1)).toBe('D');
    expect(runner.contexts.D).toEqual({
      A: 'out-A',
      B: { error: { message: 'boom' } },
      C: 'out-C',
    });
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it('mixed policies — a step the absorbed failure made ready runs to its end, and the fatal failure still fails the run', async () => {
    // B settles before C because it started first, so S starts before C's failure is processed.
    const runner = makeRunner({
      B: { throws: 'soft' },
      C: { throws: 'hard' },
    });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B', 'continue'), trigger('C', 'fail'), trigger('S')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'S')],
      ),
      runner.port,
      events.port,
    );

    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'hard' });
    expect(runner.callOrder).toContain('S');
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'S')).toBe(true);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('fatal failure — a sibling that completed before it: its dead branch is skipped and the step it made ready runs to its end', async () => {
    // A fans out to D (routes to X) and C (fatal). D's pruned Y branch still owes a
    // node_skipped: a failed run is exactly where a post-mortem needs to tell "never
    // taken" from "never reached". execution_failed stays last so the SSE drain, which
    // closes on the terminal event, never truncates the skips.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, C: { throws: 'hard', holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('D'), trigger('C', 'fail'), trigger('L'), trigger('M')],
        [edge('e1', 'A', 'D'), edge('e2', 'A', 'C'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Y')],
      ),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('C');
    const outcome = await run;

    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'M', reason: 'branch_not_taken' }]);
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'L')).toBe(true);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(outcome).toEqual({ status: 'failed', error: { message: 'hard' } });
  });

  it('fatal failure — a sibling that completes after it propagates nothing: no skip, and its successor never starts', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X', holds: true }, C: { throws: 'hard' } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('D'), trigger('C', 'fail'), trigger('L'), trigger('M')],
        [edge('e1', 'A', 'D'), edge('e2', 'A', 'C'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Y')],
      ),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('D');
    const outcome = await run;

    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'D')).toBe(true);
    expect(skipsFrom(events.events)).toEqual([]);
    expect(events.events.some((event) => event.nodeId === 'L')).toBe(false);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(outcome).toEqual({ status: 'failed', error: { message: 'hard' } });
  });

  it('fatal failure — nodes downstream of the fatal node get no event at all', async () => {
    // N sits behind the fatal C. It is not skipped (nothing routed away from it),
    // it is simply never resolved — the distinction the sibling execution_incomplete
    // work owns. Emitting node_skipped here would claim a decision that never happened.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, C: { throws: 'hard' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('D'), trigger('C', 'fail'), trigger('L'), trigger('M'), trigger('N')],
        [
          edge('e1', 'A', 'D'),
          edge('e2', 'A', 'C'),
          edge('e3', 'D', 'L', 'X'),
          edge('e4', 'D', 'M', 'Y'),
          edge('e5', 'C', 'N'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(events.events.some((event) => event.nodeId === 'N')).toBe(false);
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'M', reason: 'branch_not_taken' }]);
  });

  it("two fatal failures — the first processed names the run's error, neither propagates", async () => {
    const runner = makeRunner({ C1: { throws: 'first' }, C2: { throws: 'second' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('A'), trigger('C1', 'fail'), trigger('C2', 'fail'), trigger('X1'), trigger('X2')],
        [edge('e1', 'A', 'C1'), edge('e2', 'A', 'C2'), edge('e3', 'C1', 'X1'), edge('e4', 'C2', 'X2')],
      ),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'failed', error: { message: 'first' } });
    expect(events.events.some((event) => event.nodeId === 'X1' || event.nodeId === 'X2')).toBe(false);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it("fatal failure — an 'errorRoute' sibling settled before it still routes: its pruned branch is skipped and Recover runs to its end", async () => {
    const runner = makeRunner({ R: { throws: 'soft' }, C: { throws: 'hard', holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('R', 'errorRoute'), trigger('C', 'fail'), trigger('Recover'), trigger('S')],
        [edge('e1', 'A', 'R'), edge('e2', 'A', 'C'), edge('e3', 'R', 'Recover', 'errorRoute'), edge('e4', 'R', 'S')],
      ),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('C');
    await run;

    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'S', reason: 'branch_not_taken' }]);
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'Recover')).toBe(true);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'hard' });
  });

  it("fatal failure — an 'errorRoute' sibling settled after it routes nothing", async () => {
    const runner = makeRunner({ R: { throws: 'soft', holds: true }, C: { throws: 'hard' } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('R', 'errorRoute'), trigger('C', 'fail'), trigger('Recover'), trigger('S')],
        [edge('e1', 'A', 'R'), edge('e2', 'A', 'C'), edge('e3', 'R', 'Recover', 'errorRoute'), edge('e4', 'R', 'S')],
      ),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('R');
    await run;

    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'R')).toBe(true);
    expect(skipsFrom(events.events)).toEqual([]);
    expect(events.events.some((event) => event.nodeId === 'Recover')).toBe(false);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'hard' });
  });

  it("'errorRoute' with no 'errorRoute' edge — run ends incomplete, not as a silent DLQ", async () => {
    // Behaviour reversal: this used to end the run cleanly, documented as a silent DLQ.
    // The policy names a port, so 'errorRoute' with nothing wired to it is the same
    // broken promise as a decision routing to a handle nobody connected. Deliberate
    // absorption is what 'continue' is for.
    const runner = makeRunner({ A: { throws: 'boom' } });
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('A', 'errorRoute')], []), runner.port, events.port);

    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'A')).toBe(true);
    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'A', port: 'errorRoute' }] });
    expect(events.statuses.at(-1)?.status).toBe('incomplete');
  });

  it("'continue' does not fire edges tagged with the reserved 'errorRoute' source handle", async () => {
    // Regression pin: the error branch is reserved for 'errorRoute'. With
    // 'continue', the failed node's downstream still runs, but the
    // dedicated error edge stays dormant.
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B', 'continue'), trigger('Success'), trigger('ErrorBranch')],
        [edge('e1', 'A', 'B'), edge('e2', 'B', 'Success'), edge('e3', 'B', 'ErrorBranch', 'errorRoute')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B', 'Success']);
    expect(events.events.some((event) => event.type === 'node_started' && event.nodeId === 'ErrorBranch')).toBe(false);
    // B failed, but its dedicated error edge is dormant rather than routed away from —
    // reporting 'branch_not_taken' here would read as a contradiction next to node_failed.
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'ErrorBranch', reason: 'error_route_not_taken' }]);
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it("success path prunes edges tagged with the reserved 'errorRoute' source handle", async () => {
    // Reservation applies even when nothing throws: a happy-path node
    // never fires its 'errorRoute' branch.
    const runner = makeRunner({});
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('Success'), trigger('ErrorBranch')],
        [edge('e1', 'A', 'Success'), edge('e2', 'A', 'ErrorBranch', 'errorRoute')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'Success']);
    expect(events.events.some((event) => event.type === 'node_started' && event.nodeId === 'ErrorBranch')).toBe(false);
    // Every healthy run of a graph with error handling wired up lands here, so the
    // reason has to say "nothing failed" rather than "a branch was not taken".
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'ErrorBranch', reason: 'error_route_not_taken' }]);
    expect(events.statuses.at(-1)?.status).toBe('completed');
  });

  it('dormant error branch — the subtree below it is still upstream_skipped', async () => {
    // Only the head of the dormant branch gets the error-specific reason; nodes deeper
    // in it were skipped because their predecessor was, same as any other dead branch.
    const runner = makeRunner({});
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('Success'), trigger('ErrorBranch'), trigger('Cleanup')],
        [
          edge('e1', 'A', 'Success'),
          edge('e2', 'A', 'ErrorBranch', 'errorRoute'),
          edge('e3', 'ErrorBranch', 'Cleanup'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(skipsFrom(events.events)).toEqual([
      { nodeId: 'ErrorBranch', reason: 'error_route_not_taken' },
      { nodeId: 'Cleanup', reason: 'upstream_skipped' },
    ]);
  });

  it('mixed incoming pruning — a routed-away branch outranks a dormant error edge', async () => {
    // J hangs off both S1's dormant error edge and S2's branch that routed to K.
    // Something actively routed away from J, so that is the reason worth reporting;
    // calling it a dormant error branch would hide a real routing decision.
    const runner = makeRunner({ S2: { output: 's2', nextPort: 'P' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('S1'), trigger('S2'), trigger('J'), trigger('K')],
        [
          edge('e1', 'A', 'S1'),
          edge('e2', 'A', 'S2'),
          edge('e3', 'S1', 'J', 'errorRoute'),
          edge('e4', 'S2', 'J', 'Q'),
          edge('e5', 'S2', 'K', 'P'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder.sort()).toEqual(['A', 'K', 'S1', 'S2']);
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'J', reason: 'branch_not_taken' }]);
  });

  it('mixed incoming pruning — precedence holds when the error edge resolves last', async () => {
    // Mirror of the previous case with the two sources declared the other way round.
    // A last-edge-wins rule would flip this to error_route_not_taken.
    const runner = makeRunner({ S2: { output: 's2', nextPort: 'P' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('S2'), trigger('S1'), trigger('J'), trigger('K')],
        [
          edge('e1', 'A', 'S2'),
          edge('e2', 'A', 'S1'),
          edge('e3', 'S2', 'J', 'Q'),
          edge('e4', 'S1', 'J', 'errorRoute'),
          edge('e5', 'S2', 'K', 'P'),
        ],
      ),
      runner.port,
      events.port,
    );

    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'J', reason: 'branch_not_taken' }]);
  });
});

describe('runGraph — node_skipped emit failures', () => {
  // node_skipped is advisory: it reports a node that was never going to execute.
  // An exhausted emit must therefore not take down a run that is otherwise healthy —
  // unlike node_started/node_completed, which describe real work and route through
  // errorPolicy. The lost row leaves a sequence gap the backend drain steps over.
  it('a failing node_skipped emit does not fail the run', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' } });
    const events = makeEvents({ type: 'node_skipped', nodeId: 'C', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput([start('D'), trigger('B'), trigger('C')], [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'completed' });
    expect(events.statuses.at(-1)).toEqual({ status: 'completed', errorMessage: undefined });
    expect(events.events.some((event) => event.type === 'execution_completed')).toBe(true);
    // The run carried on past the failed emit — B still executed.
    expect(runner.callOrder).toEqual(['D', 'B']);
  });

  it('a failing skip emit does not suppress the remaining skips of the completion', async () => {
    // Per-emit try/catch, not one wrapping the loop: C2 is still reported after C1 fails.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' } });
    const events = makeEvents({ type: 'node_skipped', nodeId: 'C1', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C1'), trigger('C2')],
        [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C1', 'Y'), edge('e3', 'D', 'C2', 'Z')],
      ),
      runner.port,
      events.port,
    );

    expect(skipsFrom(events.events)).toEqual([
      { nodeId: 'C1', reason: 'branch_not_taken' },
      { nodeId: 'C2', reason: 'branch_not_taken' },
    ]);
    expect(outcome).toEqual({ status: 'completed' });
  });

  it('a failing skip emit in a failing run still ends with execution_failed last', async () => {
    // The swallowed emit must not disturb the terminal-event contract.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, C: { throws: 'hard' } });
    const events = makeEvents({ type: 'node_skipped', nodeId: 'M', message: 'events table unreachable' });

    const outcome = await runGraph(
      makeInput(
        [start('A'), trigger('D'), trigger('C', 'fail'), trigger('L'), trigger('M')],
        [edge('e1', 'A', 'D'), edge('e2', 'A', 'C'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Y')],
      ),
      runner.port,
      events.port,
    );

    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(outcome).toEqual({ status: 'failed', error: { message: 'hard' } });
    expect(events.statuses.at(-1)).toEqual({ status: 'failed', errorMessage: 'hard' });
  });
});

describe('runGraph — incomplete runs (dead ends)', () => {
  it('decision routes to an unwired handle — run ends incomplete and names the node and port', async () => {
    // The motivating case: the decision picks 'Y' but no edge carries that handle — the
    // branch was renamed in config while the edge kept the old name, or was never wired.
    // Previously the run closed as completed with a chunk of graph never run. (Deleting
    // a node's sole incoming edge is a different shape, caught earlier as an
    // orphaned-nodes failure; the deletion shape that reaches this rule is the join
    // test below.)
    const runner = makeRunner({ D: { output: { matchedBranch: 'Y' }, nextPort: 'Y' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('D'), trigger('B')], [edge('e1', 'D', 'B', 'X')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D']);
    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'Y' }] });
    expect(events.events.at(-1)).toEqual({
      type: 'execution_incomplete',
      nodeId: undefined,
      payload: { deadEnds: [{ nodeId: 'D', port: 'Y' }] },
    });
    expect(events.events.some((event) => event.type === 'execution_completed')).toBe(false);
    expect(events.statuses.at(-1)).toEqual({ status: 'incomplete', errorMessage: undefined });
  });

  it('decision with no outgoing edges at all — same rule, no special case', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' } });
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('D')], []), runner.port, events.port);

    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'X' }] });
  });

  it('edge deleted from a join — dead end recorded while the join still runs via its other input', async () => {
    // The genuine-deletion shape that reaches the rule: D's 'Y' edge was removed, but
    // its former target J keeps another input (S→J), so the orphan check never fires.
    // D still picks 'Y' — a dead end — D's surviving 'X' edge is pruned, and J runs
    // through S with only that live input.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'Y' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('S'), trigger('D'), trigger('J')],
        [edge('e1', 'S', 'D'), edge('e2', 'S', 'J'), edge('e3', 'D', 'J', 'X')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['S', 'D', 'J']);
    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'Y' }] });
    expect(skipsFrom(events.events)).toEqual([]);
  });

  it('plain leaf returns no port — still a completed run', async () => {
    // The negative case the rule hinges on: a branch that simply ends is not a dead end.
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'completed' });
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
  });

  it('successful node whose only outgoing edges are error edges — still completed', async () => {
    // A success with an unconnected error branch is a leaf as far as the success path is
    // concerned: `nextPort` is undefined, so the rule must not fire. The case most likely
    // to break under a careless refactor of the dead-end check.
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('Recovery')], [edge('e1', 'A', 'Recovery', 'errorRoute')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A']);
    expect(outcome).toEqual({ status: 'completed' });
  });

  it('an empty-string nextPort on a leaf is not a dead end — falsy means no port', async () => {
    // The router (`isEdgeLive`) treats a falsy nextPort as "no restriction", so the
    // dead-end rule must agree: '' promised nothing, the node is a plain leaf.
    const runner = makeRunner({ D: { output: 'd', nextPort: '' } });
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('D')], []), runner.port, events.port);

    expect(outcome).toEqual({ status: 'completed' });
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
  });

  it('an empty-string nextPort with a regular edge routes like no port — every edge fires', async () => {
    // The router half of the same contract: '' does not restrict routing, so B runs.
    // If this and the leaf case above ever disagree, one value has two meanings again.
    const runner = makeRunner({ D: { output: 'd', nextPort: '' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('D'), trigger('B')], [edge('e1', 'D', 'B')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D', 'B']);
    expect(outcome).toEqual({ status: 'completed' });
  });

  it('a null nextPort smuggled through unvalidated config is not a dead end', async () => {
    // Config reaches the runner as z.unknown(), and executeDecision returns
    // branch.sourceHandle verbatim — so null arrives at runtime despite the string
    // typing. It must not end up in the `port: string` payload field.
    const runner = makeRunner({ D: { output: 'd', nextPort: null as unknown as string } });
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('D')], []), runner.port, events.port);

    expect(outcome).toEqual({ status: 'completed' });
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
  });

  it('a dead end does not stop the rest of the graph', async () => {
    // Two legs off the start. Leg 1 dead-ends at D; leg 2 must still run to completion,
    // and the run reports incomplete only at the end.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'gone' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('S'), trigger('D'), trigger('Leg2'), trigger('Leg2Prime')],
        [edge('e1', 'S', 'D'), edge('e2', 'S', 'Leg2'), edge('e3', 'Leg2', 'Leg2Prime')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['S', 'D', 'Leg2', 'Leg2Prime']);
    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'gone' }] });
  });

  it('several dead ends in one run are all collected', async () => {
    // Both decisions DO have an outgoing edge — just on a handle neither of them picked,
    // so X is pruned and skipped while both routes are recorded as dead ends.
    const runner = makeRunner({
      D1: { output: 'd1', nextPort: 'gone-1' },
      D2: { output: 'd2', nextPort: 'gone-2' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('S'), trigger('D1'), trigger('D2'), trigger('X')],
        [edge('e1', 'S', 'D1'), edge('e2', 'S', 'D2'), edge('e3', 'D1', 'X', 'other'), edge('e4', 'D2', 'X', 'other')],
      ),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({
      status: 'incomplete',
      deadEnds: [
        { nodeId: 'D1', port: 'gone-1' },
        { nodeId: 'D2', port: 'gone-2' },
      ],
    });
  });

  it('a fatal node failure takes precedence over a dead end', async () => {
    // Both happen in one run. Failure returns early, so the run never reaches the
    // terminal incomplete check and no execution_incomplete is emitted.
    const runner = makeRunner({
      D: { output: 'd', nextPort: 'gone' },
      Boom: { throws: 'boom' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('S'), trigger('D'), trigger('Boom')], [edge('e1', 'S', 'D'), edge('e2', 'S', 'Boom')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
    expect(events.statuses.at(-1)?.status).toBe('failed');
  });

  it('a cycle still fails rather than reporting incomplete', async () => {
    // 'stalled' keeps meaning exactly one thing: nodes that never became ready. That is a
    // genuine stall and stays a failure, deliberately not folded into 'incomplete'.
    const runner = makeRunner({ D: { output: 'd', nextPort: 'gone' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('S'), trigger('D'), trigger('B'), trigger('C')],
        [edge('e1', 'S', 'D'), edge('e2', 'S', 'B'), edge('e3', 'B', 'C'), edge('e4', 'C', 'B')],
      ),
      runner.port,
      events.port,
    );

    expect(outcome.status).toBe('failed');
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
  });
});

describe('runGraph: outcomes', () => {
  const rejected = { value: 'rejected', resolvedBy: 'human' };

  it('a completion with an outcome may leave its port unrouted: the run completes and records it', async () => {
    const runner = makeRunner({ D: { output: 'no', nextPort: 'rejected', outcome: rejected } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('D'), trigger('B')], [edge('e1', 'D', 'B', 'approved')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'D' } });
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'B', reason: 'branch_not_taken' }]);
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
    expect(events.events.at(-1)).toEqual({
      type: 'execution_completed',
      nodeId: undefined,
      payload: { outcome: { ...rejected, nodeId: 'D' } },
    });
    expect(events.statuses.at(-1)).toEqual({ status: 'completed', errorMessage: undefined, outcome: rejected });
  });

  it('the same completion without an outcome is still a dead end', async () => {
    const runner = makeRunner({ D: { output: 'no', nextPort: 'rejected' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('D'), trigger('B')], [edge('e1', 'D', 'B', 'approved')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'rejected' }] });
    expect(events.statuses.at(-1)?.outcome).toBeUndefined();
  });

  it('arrives through the resolution port like any completion', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B', 'approved')]),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.resolveGate('A', { output: 'no', nextPort: 'rejected', outcome: rejected });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'A' } });
    expect(runner.callOrder).toEqual(['A']);
    expect(events.events.filter((event) => event.nodeId === 'A').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
      'node_completed',
    ]);
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'completed', outcome: rejected },
    ]);
  });

  it('records the outcome even when the port is routed', async () => {
    const runner = makeRunner({ D: { output: 'no', nextPort: 'rejected', outcome: rejected } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C')],
        [edge('e1', 'D', 'B', 'approved'), edge('e2', 'D', 'C', 'rejected')],
      ),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['D', 'C']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'D' } });
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'B', reason: 'branch_not_taken' }]);
  });

  it('a run without an outcome closes completed with no outcome in the event or the status write', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('A')], []), runner.port, events.port);

    expect(outcome).toEqual({ status: 'completed' });
    expect(events.events.at(-1)).toEqual({ type: 'execution_completed', nodeId: undefined, payload: undefined });
    expect(events.statuses.at(-1)).toEqual({ status: 'completed' });
    expect(events.statuses.at(-1)?.outcome).toBeUndefined();
  });

  it("two outcomes from parallel steps: the step earliest in definition.nodes names the run's, not the first to complete", async () => {
    const escalated = { value: 'escalated', resolvedBy: 'policy' };
    const runner = makeRunner({
      D1: { output: 'first', nextPort: 'gone-1', outcome: rejected },
      D2: { output: 'second', nextPort: 'gone-2', outcome: escalated },
    });
    const events = makeEvents();

    // Edges listed in the opposite order to the nodes, so D2 starts and completes first.
    const outcome = await runGraph(
      makeInput([start('S'), trigger('D1'), trigger('D2')], [edge('e1', 'S', 'D2'), edge('e2', 'S', 'D1')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['S', 'D2', 'D1']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'D1' } });
    expect(events.statuses.at(-1)?.outcome).toEqual(rejected);
    expect(events.events.some((event) => event.type === 'execution_incomplete')).toBe(false);
    const completed = events.events.filter((event) => event.type === 'node_completed').map((event) => event.payload);
    expect(completed).toEqual([
      { output: 'out-S' },
      { output: 'second', nextPort: 'gone-2' },
      { output: 'first', nextPort: 'gone-1' },
    ]);
  });

  it('an outcome on a completion that names no port is recorded too, and the graph routes as usual', async () => {
    const runner = makeRunner({ A: { output: 'done', outcome: rejected } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'A' } });
  });

  it('an unrelated dead end still ends the run incomplete, and no outcome is recorded', async () => {
    const runner = makeRunner({
      D: { output: 'no', nextPort: 'rejected', outcome: rejected },
      X: { output: 'x', nextPort: 'gone' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('S'), trigger('D'), trigger('X')], [edge('e1', 'S', 'D'), edge('e2', 'S', 'X')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'X', port: 'gone' }] });
    expect(events.events.some((event) => event.type === 'execution_completed')).toBe(false);
    expect(events.statuses.at(-1)).toEqual({ status: 'incomplete' });
    expect(events.statuses.at(-1)?.outcome).toBeUndefined();
  });

  it('a fatal failure after an outcome fails the run, and the outcome goes with it', async () => {
    const runner = makeRunner({
      A: { output: 'no', nextPort: 'rejected', outcome: rejected },
      F: { throws: 'boom' },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('F')], [edge('e1', 'A', 'F', 'rejected')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.some((event) => event.type === 'execution_completed')).toBe(false);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an empty object', {}],
    ['a bare string', 'rejected'],
    ['a missing resolvedBy', { value: 'rejected' }],
    ['a blank resolvedBy', { value: 'rejected', resolvedBy: '' }],
    ['whitespace-only strings', { value: ' ', resolvedBy: '\t\n' }],
  ])('a shapeless outcome smuggled through unvalidated config is no outcome: %s', async (_shape, smuggled) => {
    const runner = makeRunner({
      D: { output: 'no', nextPort: 'rejected', outcome: smuggled as ExecutionOutcome },
    });
    const events = makeEvents();

    const outcome = await runGraph(makeInput([start('D')], []), runner.port, events.port);

    expect(outcome).toEqual({ status: 'incomplete', deadEnds: [{ nodeId: 'D', port: 'rejected' }] });
    expect(events.statuses.at(-1)?.outcome).toBeUndefined();
  });

  it("outcomes of a step and its successor: the step's is the run's, though the successor is earlier in definition.nodes", async () => {
    const escalated = { value: 'escalated', resolvedBy: 'policy' };
    const runner = makeRunner({
      A: { output: 'first', outcome: rejected },
      B: { output: 'second', nextPort: 'gone', outcome: escalated },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([trigger('B'), start('A')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'A' } });
  });

  it("outcomes of a step and a later one on its path, with a silent step between: the earlier step's is the run's", async () => {
    const escalated = { value: 'escalated', resolvedBy: 'policy' };
    const runner = makeRunner({
      A: { output: 'first', outcome: rejected },
      B: { output: 'second', nextPort: 'gone', outcome: escalated },
    });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([trigger('B'), trigger('M'), start('A')], [edge('e1', 'A', 'M'), edge('e2', 'M', 'B')]),
      runner.port,
      events.port,
    );

    expect(runner.callOrder).toEqual(['A', 'M', 'B']);
    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'A' } });
  });

  it('two parked nodes resolved in reverse order: definition order picks the winner', async () => {
    const escalated = { value: 'escalated', resolvedBy: 'policy' };
    const runner = makeGatedRunner({ B: { waits: true }, C: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput([start('S'), trigger('B'), trigger('C')], [edge('e1', 'S', 'B'), edge('e2', 'S', 'C')]),
      runner.port,
      events.port,
    );
    await runner.whenParked(2);
    runner.resolveGate('C', { output: 'c', nextPort: 'gone-c', outcome: escalated });
    runner.resolveGate('B', { output: 'b', nextPort: 'gone-b', outcome: rejected });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed', outcome: { ...rejected, nodeId: 'B' } });
  });
});

describe('runGraph — run status', () => {
  it('writes running right after execution_started, before the first node runs', async () => {
    const runner = makeRunner();
    const trail: string[] = [];
    const recording: EventEmitterPort = {
      async emitEvent(_executionId, type) {
        trail.push(type);
      },
      async updateStatus(_executionId, status) {
        trail.push(`status:${status}`);
      },
    };

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, recording);

    expect(trail.slice(0, 3)).toEqual(['execution_started', 'status:running', 'node_started']);
    expect(trail.at(-1)).toBe('status:completed');
  });

  it('a failing running write at start does not cost the run', async () => {
    const runner = makeRunner();
    const events = makeEvents(undefined, { status: 'running', message: 'db down' });

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(events.statuses.map((entry) => entry.status)).toEqual(['running', 'completed']);
  });

  it('a run recorded before the running-at-start patch writes running only on a resume', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();
    // The id is stored in Event History by the Temporal adapter, so it is pinned verbatim.
    const asked: PatchId[] = [];
    const recordedBeforePatch: VersioningPort = {
      isPatched(patchId) {
        asked.push(patchId);
        return patchId === 'wb-event-scheduler';
      },
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
      recordedBeforePatch,
    );
    await runner.whenParked(1);
    expect(asked).toEqual(['wb-event-scheduler', 'wb-running-status-at-start']);
    expect(events.statuses).toEqual([{ status: 'waiting' }]);

    runner.resolveGate('A', { output: 'approved' });
    expect(await run).toEqual({ status: 'completed' });
    expect(events.statuses.map((entry) => entry.status)).toEqual(['waiting', 'running', 'completed']);
  });
});

describe('runGraph — node_started payload', () => {
  it('records the node config and the ids of the outputs visible at start', async () => {
    const runner = makeRunner({ A: { output: 'a-result' } });
    const events = makeEvents();

    await runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, events.port);

    expect(startedPayload(events.events, 'A')).toEqual({ config: {}, visibleNodeIds: [] });
    expect(startedPayload(events.events, 'B')).toEqual({ config: {}, visibleNodeIds: ['A'] });
    expect(reconstructNodeInputs(events.events, 'B')).toEqual({ config: {}, nodeOutputs: { A: 'a-result' } });
  });

  it('diamond A→{B,C}→D — concurrent siblings record their ancestors, not each other', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );

    expect(startedPayload(events.events, 'B')).toEqual({ config: {}, visibleNodeIds: ['A'] });
    expect(startedPayload(events.events, 'C')).toEqual({ config: {}, visibleNodeIds: ['A'] });
    expect(startedPayload(events.events, 'D')).toEqual({ config: {}, visibleNodeIds: ['A', 'B', 'C'] });
    expect(reconstructNodeInputs(events.events, 'D')).toEqual({
      config: {},
      nodeOutputs: { A: 'out-A', B: 'out-B', C: 'out-C' },
    });
  });

  it('a skipped ancestor is not among the visible outputs', async () => {
    const runner = makeRunner({ D: { nextPort: 'X' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('D'), trigger('B'), trigger('C'), trigger('E')],
        [edge('e1', 'D', 'B', 'X'), edge('e2', 'D', 'C', 'Y'), edge('e3', 'B', 'E'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
    );

    expect(skipsFrom(events.events).map((skip) => skip.nodeId)).toEqual(['C']);
    expect(startedPayload(events.events, 'E')).toEqual({ config: {}, visibleNodeIds: ['D', 'B'] });
  });

  it("reconstructs the absorbed error output of an upstream 'continue' node from its node_failed event", async () => {
    const runner = makeRunner({ Boom: { throws: 'boom' } });
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('S'), trigger('Boom', 'continue'), trigger('D')],
        [edge('e1', 'S', 'Boom'), edge('e2', 'Boom', 'D')],
      ),
      runner.port,
      events.port,
    );

    expect(startedPayload(events.events, 'D')).toEqual({ config: {}, visibleNodeIds: ['S', 'Boom'] });
    expect(reconstructNodeInputs(events.events, 'D')).toEqual({
      config: {},
      nodeOutputs: { S: 'out-S', Boom: { error: { message: 'boom' } } },
    });
  });

  it('redacts recorded payloads while the executor still receives the real values', async () => {
    const nodeB: TestNode = { id: 'B', type: 'test/node', config: { apiKey: 'sk-live', prompt: 'hello' } };
    const receivedConfigs: Record<string, unknown> = {};
    const contexts: Record<string, Record<string, unknown>> = {};
    const runner: ActivityRunnerPort<TestNode> = {
      async executeNode(node, context) {
        receivedConfigs[node.id] = node.config;
        contexts[node.id] = { ...context.nodeOutputs };
        return { output: node.id === 'B' ? { authToken: 'tok-123', text: 'done' } : `out-${node.id}` };
      },
    };
    const events = makeEvents();

    await runGraph(
      makeInput([start('A'), nodeB, trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      runner,
      events.port,
    );

    // Recorded history is masked...
    expect(startedPayload(events.events, 'B')).toEqual({
      config: { apiKey: REDACTED, prompt: 'hello' },
      visibleNodeIds: ['A'],
    });
    const completedB = events.events.find((event) => event.type === 'node_completed' && event.nodeId === 'B');
    expect(completedB?.payload).toEqual({ output: { authToken: REDACTED, text: 'done' } });

    // ...and stays masked through reconstruction, which joins ids back to the
    // recorded (redacted) completion payloads...
    expect(reconstructNodeInputs(events.events, 'C')).toEqual({
      config: {},
      nodeOutputs: { A: 'out-A', B: { authToken: REDACTED, text: 'done' } },
    });

    // ...while execution saw the real values: B got its config untouched, and
    // downstream C got B's unredacted output.
    expect(receivedConfigs.B).toEqual({ apiKey: 'sk-live', prompt: 'hello' });
    expect(contexts.C).toEqual({ A: 'out-A', B: { authToken: 'tok-123', text: 'done' } });
  });
});

describe('runGraph — waiting results', () => {
  // The runner reads no `decisionRequest`, deliberately: it learns no product's vocabulary.
  // The field's public JSDoc and the backend README say so; this holds them to it.
  it('runs a node carrying a decisionRequest like any other: only a waiting result parks', async () => {
    const deciding: TestNode = {
      id: 'B',
      type: 'test/node',
      config: {},
      decisionRequest: {
        version: 1,
        actions: [{ name: 'approve', label: 'Approve', effect: 'resume', port: 'approved', reasonRequired: false }],
        schema: { type: 'object', properties: {} },
      },
    };
    const { port, callOrder } = makeRunner();
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), deciding, trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
      port,
      events.port,
    );

    expect(outcome.status).toBe('completed');
    expect(callOrder).toEqual(['A', 'B', 'C']);
    expect(events.events.map((event) => event.type)).not.toContain('node_waiting');
    expect(events.statuses.map((status) => status.status)).not.toContain('waiting');
  });

  it('fails the run when the adapter has no awaitResolution, even with errorPolicy continue on the gate', async () => {
    const runner = makeRunner({ A: { waits: true } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A', 'continue'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    const message = 'Node "A" returned a waiting result, but this engine adapter does not support waiting nodes';
    expect(outcome).toEqual({ status: 'failed', error: { message, code: 'waiting_unsupported' } });
    expect(runner.callOrder).toEqual(['A']);
    // No node_failed for the gate, and B is never-reached rather than skipped.
    expect(events.events.map((event) => event.type)).toEqual(['execution_started', 'node_started', 'execution_failed']);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'failed', errorMessage: message }]);
  });

  it('passes the executor deadline to awaitResolution', async () => {
    const deadline = { afterMs: 5000, onExpiry: { output: 'x', nextPort: 'expired' } };
    const runner = makeGatedRunner({ A: { waits: true, deadline } });
    const run = runGraph(makeInput([start('A')], []), runner.port, makeEvents().port);
    await runner.whenParked(1);

    expect(runner.awaitCalls).toEqual([['A', deadline]]);

    runner.resolveGate('A', { output: 'approved' });
    await run;
  });

  it('puts dueAt from awaitResolution in the node_waiting payload', async () => {
    const runner = makeGatedRunner({ A: { waits: true } }, { dueAt: '2026-11-03T12:00:00.000Z' });
    const events = makeEvents();
    const run = runGraph(makeInput([start('A')], []), runner.port, events.port);
    await runner.whenParked(1);

    expect(events.events.find((event) => event.type === 'node_waiting')?.payload).toEqual({
      dueAt: '2026-11-03T12:00:00.000Z',
    });

    runner.resolveGate('A', { output: 'approved' });
    await run;
  });

  it('emits node_waiting with no payload when there is no deadline', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();
    const run = runGraph(makeInput([start('A')], []), runner.port, events.port);
    await runner.whenParked(1);

    expect(events.events.find((event) => event.type === 'node_waiting')?.payload).toBeUndefined();

    runner.resolveGate('A', { output: 'approved' });
    await run;
  });

  it('parks a single gate, resumes it on the verdict, and downstream sees the verdict output', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();

    const run = runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, events.port);
    await runner.whenParked(1);

    expect(runner.parkedIds()).toEqual(['A']);
    expect(events.events.map((event) => event.type)).toEqual(['execution_started', 'node_started', 'node_waiting']);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'waiting' }]);
    expect(runner.callOrder).toEqual(['A']);

    runner.resolveGate('A', { output: 'approved' });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(runner.contexts.B).toEqual({ A: 'approved' });
    expect(events.events.map((event) => event.type)).toEqual([
      'execution_started',
      'node_started',
      'node_waiting',
      'node_completed',
      'node_started',
      'node_completed',
      'execution_completed',
    ]);
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'completed' },
    ]);
  });

  it('routes the verdict through nextPort like any completion', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C')],
        [edge('e1', 'A', 'B', 'approved'), edge('e2', 'A', 'C', 'rejected')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.resolveGate('A', { output: 'no', nextPort: 'rejected' });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'C']);
    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'B', reason: 'branch_not_taken' }]);
  });

  it('two parallel gates wait concurrently and take their verdicts independently', async () => {
    const runner = makeGatedRunner({ B: { waits: true }, C: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(2);

    expect(runner.parkedIds().sort()).toEqual(['B', 'C']);
    const waitingNodes = events.events.filter((event) => event.type === 'node_waiting').map((event) => event.nodeId);
    expect(waitingNodes.sort()).toEqual(['B', 'C']);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'waiting' }]);

    runner.resolveGate('C', { output: 'c-verdict' });
    await flush();
    expect(runner.callOrder).toEqual(['A', 'B', 'C']);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'waiting' }]);

    runner.resolveGate('B', { output: 'b-verdict' });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder.filter((id) => id === 'D')).toHaveLength(1);
    expect(runner.contexts.D).toEqual({ A: 'out-A', B: 'b-verdict', C: 'c-verdict' });
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'completed' },
    ]);
  });

  it('parks and resumes even when the waiting status write fails', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents(undefined, { status: 'waiting', message: 'db down' });

    const run = runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, events.port);
    await runner.whenParked(1);
    runner.resolveGate('A', { output: 'approved' });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'B']);
    // The failed write was attempted, absorbed, and the counter still reached zero.
    expect(events.statuses.map((entry) => entry.status)).toEqual(['running', 'waiting', 'running', 'completed']);
  });

  it('a delivered verdict survives a failing running status write', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents(undefined, { status: 'running', message: 'db down' });

    const run = runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, events.port);
    await runner.whenParked(1);
    runner.resolveGate('A', { output: 'approved' });
    const outcome = await run;

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.contexts.B).toEqual({ A: 'approved' });
    expect(events.events.filter((event) => event.nodeId === 'A').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
      'node_completed',
    ]);
  });

  it('a fatal failure beside a parked step: the step still takes its verdict, then the run fails', async () => {
    const runner = makeGatedRunner({ B: { waits: true }, C: { throws: 'boom' } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D')],
      ),
      runner.port,
      events.port,
    );
    expect(await outcomeAfterFlush(run)).toBe('open');
    expect(events.events).toContainEqual({ type: 'node_failed', nodeId: 'C', payload: { error: { message: 'boom' } } });

    runner.resolveGate('B', { output: 'approved' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(runner.abandonCalls).toEqual([]);
    expect(events.events).toContainEqual({ type: 'node_completed', nodeId: 'B', payload: { output: 'approved' } });
    expect(runner.callOrder).not.toContain('D');
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'failed', errorMessage: 'boom' },
    ]);
  });

  it('two waits in a failing run: the run fails only once the last takes its verdict', async () => {
    const runner = makeGatedRunner({
      B: { holds: true, waits: true },
      C: { waits: true },
      F: { holds: true, throws: 'boom' },
    });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('F')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'A', 'F')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.release('B');
    await runner.whenParked(2);
    runner.release('F');
    await flush();
    runner.resolveGate('C', { output: 'c' });
    expect(await outcomeAfterFlush(run)).toBe('open');

    runner.resolveGate('B', { output: 'b' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(runner.abandonCalls).toEqual([]);
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'failed', errorMessage: 'boom' },
    ]);
  });

  it('a step that returns waiting after the failure is not parked', async () => {
    const runner = makeGatedRunner({ C: { throws: 'boom' }, G: { holds: true, waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput([start('A'), trigger('C'), trigger('G')], [edge('e1', 'A', 'C'), edge('e2', 'A', 'G')]),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('G');

    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(runner.awaitCalls).toEqual([]);
    expect(events.events.filter((event) => event.nodeId === 'G').map((event) => event.type)).toEqual(['node_started']);
    expect(events.statuses.map((entry) => entry.status)).not.toContain('waiting');
  });

  it('a failure that lands while node_waiting is being announced leaves the wait open', async () => {
    const runner = makeGatedRunner({ B: { waits: true }, C: { throws: 'boom' } });
    const events = makeEvents();
    let releaseWaiting: (() => void) | undefined;
    const waitingHeld = new Promise<void>((resolve) => {
      releaseWaiting = resolve;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'C')).toBe(true);

    releaseWaiting?.();
    expect(await outcomeAfterFlush(run)).toBe('open');
    runner.resolveGate('B', { output: 'approved' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(runner.abandonCalls).toEqual([]);
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'failed', errorMessage: 'boom' },
    ]);
    expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
      'node_completed',
    ]);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a node_waiting write that fails in a failing run after the verdict landed completes the node with it', async () => {
    const runner = makeGatedRunner({ B: { waits: true }, C: { throws: 'boom' } }, { keepsResolved: ['B'] });
    const events = makeEvents();
    let failWaiting: ((error: Error) => void) | undefined;
    const waitingHeld = new Promise<void>((_resolve, reject) => {
      failWaiting = reject;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    runner.resolveGate('B', { output: 'approved' });
    failWaiting?.(new Error('db down'));

    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
      'node_started',
      'node_completed',
    ]);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'failed', errorMessage: 'boom' }]);
    expect(runner.abandonCalls).toEqual(['B']);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a node_waiting write that fails in a failing run fails the step and drops its wait', async () => {
    const runner = makeGatedRunner({ B: { waits: true }, C: { throws: 'boom' } });
    const events = makeEvents();
    let failWaiting: ((error: Error) => void) | undefined;
    const waitingHeld = new Promise<void>((_resolve, reject) => {
      failWaiting = reject;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    try {
      const run = runGraph(
        makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
        runner.port,
        holding,
      );
      await flush();
      expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'C')).toBe(true);
      expect(runner.abandonCalls).toEqual([]);

      failWaiting?.(new Error('db down'));
      expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
      expect(events.events).toContainEqual({
        type: 'node_failed',
        nodeId: 'B',
        payload: { error: { message: 'db down' } },
      });
      expect(events.events.at(-1)?.type).toBe('execution_failed');
      expect(runner.abandoned).toEqual(['B']);
      await flush();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a wait that yields to a failure is dropped at once and the run fails without it', async () => {
    const runner = makeGatedRunner({ B: { waits: true, yields: true }, C: { holds: true, throws: 'boom' } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.release('C');

    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(runner.abandoned).toEqual(['B']);
    expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
    ]);
    expect(runner.callOrder).not.toContain('D');
    expect(events.events.at(-1)?.type).toBe('execution_failed');
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'failed', errorMessage: 'boom' },
    ]);
  });

  it('a wait that yields is dropped while one that does not still takes its verdict', async () => {
    const runner = makeGatedRunner({
      B: { waits: true, yields: true },
      C: { holds: true, throws: 'boom' },
      D: { waits: true },
    });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'A', 'D')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(2);
    runner.release('C');
    expect(await outcomeAfterFlush(run)).toBe('open');
    expect(runner.abandonCalls).toEqual(['B']);

    runner.resolveGate('D', { output: 'approved' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events).toContainEqual({ type: 'node_completed', nodeId: 'D', payload: { output: 'approved' } });
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'B')).toBe(false);
    expect(events.statuses).toEqual([
      { status: 'running' },
      { status: 'waiting' },
      { status: 'running' },
      { status: 'failed', errorMessage: 'boom' },
    ]);
  });

  it('a wait that yields but already took its resolution completes with it', async () => {
    const runner = makeGatedRunner(
      { B: { waits: true, yields: true }, C: { holds: true, throws: 'boom' } },
      { keepsResolved: ['B'] },
    );
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.release('C');
    expect(await outcomeAfterFlush(run)).toBe('open');
    expect(runner.abandonCalls).toEqual(['B']);

    runner.resolveGate('B', { output: 'expired' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events).toContainEqual({ type: 'node_completed', nodeId: 'B', payload: { output: 'expired' } });
    expect(runner.callOrder).not.toContain('D');
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a wait that yields, on an adapter without abandon: the runner stops waiting, and a later rejection is handled', async () => {
    const runner = makeGatedRunner(
      { B: { waits: true, yields: true }, C: { holds: true, throws: 'boom' } },
      { withoutAbandon: true },
    );
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    try {
      const run = runGraph(
        makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
        runner.port,
        makeEvents().port,
      );
      await runner.whenParked(1);
      runner.release('C');
      expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });

      runner.rejectWait('B', new Error('cancelled after the run failed'));
      await flush();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a failure that lands while a wait that yields is being announced drops it', async () => {
    const runner = makeGatedRunner({ B: { waits: true, yields: true }, C: { throws: 'boom' } });
    const events = makeEvents();
    let releaseWaiting: (() => void) | undefined;
    const waitingHeld = new Promise<void>((resolve) => {
      releaseWaiting = resolve;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    expect(runner.abandoned).toEqual(['B']);

    releaseWaiting?.();
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'failed', errorMessage: 'boom' }]);
    expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
    ]);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a failure that lands while a wait that yields but already resolved is being announced: it completes with that', async () => {
    const runner = makeGatedRunner(
      { B: { waits: true, yields: true }, C: { throws: 'boom' } },
      { keepsResolved: ['B'] },
    );
    const events = makeEvents();
    let releaseWaiting: (() => void) | undefined;
    const waitingHeld = new Promise<void>((resolve) => {
      releaseWaiting = resolve;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    expect(runner.abandonCalls).toEqual(['B']);

    releaseWaiting?.();
    expect(await outcomeAfterFlush(run)).toBe('open');
    runner.resolveGate('B', { output: 'expired' });
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
      'node_completed',
    ]);
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'failed', errorMessage: 'boom' }]);
  });

  it('a node_waiting write that fails after a wait that yields was dropped is swallowed', async () => {
    const runner = makeGatedRunner({ B: { waits: true, yields: true }, C: { throws: 'boom' } });
    const events = makeEvents();
    let failWaiting: ((error: Error) => void) | undefined;
    const waitingHeld = new Promise<void>((_resolve, reject) => {
      failWaiting = reject;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    expect(runner.abandoned).toEqual(['B']);

    failWaiting?.(new Error('db down'));
    expect(await outcomeAfterFlush(run)).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(false);
    expect(runner.abandonCalls).toEqual(['B']);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('registers the wait before announcing it: the node is parked when node_waiting is emitted', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents();
    const parkedAtAnnouncement: string[][] = [];
    const observing: EventEmitterPort = {
      emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting') parkedAtAnnouncement.push(runner.parkedIds());
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus(executionId, status, errorMessage) {
        if (status === 'waiting') parkedAtAnnouncement.push(runner.parkedIds());
        return events.port.updateStatus(executionId, status, errorMessage);
      },
    };

    const run = runGraph(makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]), runner.port, observing);
    await runner.whenParked(1);
    runner.resolveGate('A', { output: 'approved' });
    await run;

    // Once for the event, once for the status; the node was registered both times.
    expect(parkedAtAnnouncement).toEqual([['A'], ['A']]);
  });

  it('an abandoned wait rejecting later is not an unhandled rejection', async () => {
    const runner = makeGatedRunner({ A: { waits: true } }, { withoutAbandon: true });
    const events = makeEvents({ type: 'node_waiting', nodeId: 'A', message: 'db down' });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    try {
      const outcome = await runGraph(
        makeInput([start('A'), trigger('B')], [edge('e1', 'A', 'B')]),
        runner.port,
        events.port,
      );

      expect(outcome).toEqual({ status: 'failed', error: { message: 'db down' } });
      expect(runner.parkedIds()).toEqual(['A']);

      runner.rejectWait('A', new Error('cancelled after abandonment'));
      await flush();

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a failed announcement fails the node through errorPolicy and abandons its wait', async () => {
    const runner = makeGatedRunner({ A: { waits: true } });
    const events = makeEvents({ type: 'node_waiting', nodeId: 'A', message: 'db down' });

    const outcome = await runGraph(
      makeInput([start('A', 'continue'), trigger('B')], [edge('e1', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'B']);
    expect(runner.contexts.B).toEqual({ A: { error: { message: 'db down' } } });
    expect(events.events.filter((event) => event.nodeId === 'A').map((event) => event.type)).toEqual([
      'node_started',
      'node_waiting',
      'node_failed',
    ]);
    // The park never counted, so no waiting/running pair follows the start's running.
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'completed' }]);
    expect(runner.abandonCalls).toEqual(['A']);
    expect(runner.parkedIds()).toEqual([]);
  });

  it('a failed announcement after the verdict landed completes the node with the verdict', async () => {
    const runner = makeGatedRunner({ B: { waits: true } }, { keepsResolved: ['B'] });
    const events = makeEvents();
    let failWaiting: ((error: Error) => void) | undefined;
    const waitingHeld = new Promise<void>((_resolve, reject) => {
      failWaiting = reject;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_waiting' && nodeId === 'B') await waitingHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    try {
      const run = runGraph(
        makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'B', 'C')]),
        runner.port,
        holding,
      );
      await flush();
      runner.resolveGate('B', { output: 'approved' });
      failWaiting?.(new Error('db down'));

      expect(await run).toEqual({ status: 'completed' });
      expect(events.events.filter((event) => event.nodeId === 'B').map((event) => event.type)).toEqual([
        'node_started',
        'node_completed',
      ]);
      expect(runner.callOrder).toEqual(['A', 'B', 'C']);
      expect(runner.abandonCalls).toEqual(['B']);
      expect(events.statuses.map((entry) => entry.status)).not.toContain('waiting');
      await flush();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('runGraph: the event scheduler gate', () => {
  it('a run recorded without the event scheduler runs in waves: a branch beside a parked step waits for the verdict', async () => {
    const runner = makeGatedRunner({ B: { waits: true } });
    const events = makeEvents();
    const recordedBefore: VersioningPort = { isPatched: (patchId) => patchId !== 'wb-event-scheduler' };

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D'), trigger('E')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
      recordedBefore,
    );
    await runner.whenParked(1);

    expect(runner.callOrder).toEqual(['A', 'B', 'C']);

    runner.resolveGate('B', { output: 'approved' });
    expect(await run).toEqual({ status: 'completed' });
    expect(runner.callOrder).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('a run recorded without the event scheduler ignores a deadline: the wait hook gets none, node_waiting carries no due time', async () => {
    const deadline = { afterMs: 5000, onExpiry: { output: 'x', nextPort: 'expired' } };
    const runner = makeGatedRunner({ A: { waits: true, deadline } }, { dueAt: '2026-11-03T12:00:00.000Z' });
    const events = makeEvents();
    const recordedBefore: VersioningPort = { isPatched: (patchId) => patchId !== 'wb-event-scheduler' };

    const run = runGraph(makeInput([start('A')], []), runner.port, events.port, recordedBefore);
    await runner.whenParked(1);

    expect(runner.awaitCalls).toEqual([['A', undefined]]);
    expect(events.events.find((event) => event.type === 'node_waiting')?.payload).toBeUndefined();

    runner.resolveGate('A', { output: 'approved' });
    await run;
  });

  it('a new run asks once, before its first event, and takes the event scheduler', async () => {
    const runner = makeGatedRunner({ B: { waits: true } });
    const events = makeEvents();
    // Each ask with the number of events emitted before it.
    const asked: [PatchId, number][] = [];
    const newRun: VersioningPort = {
      isPatched(patchId) {
        asked.push([patchId, events.events.length]);
        return true;
      },
    };

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D'), trigger('E')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
      newRun,
    );
    await runner.whenParked(1);

    expect(runner.callOrder).toEqual(['A', 'B', 'C', 'E']);

    runner.resolveGate('B', { output: 'approved' });
    expect(await run).toEqual({ status: 'completed' });
    expect(asked.filter(([patchId]) => patchId === 'wb-event-scheduler')).toEqual([['wb-event-scheduler', 0]]);
  });
});

describe('runGraph: steps start as soon as they are ready', () => {
  it('a branch beside a parked step continues before the verdict', async () => {
    const runner = makeGatedRunner({ B: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D'), trigger('E')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);

    expect(runner.callOrder).toContain('C');
    expect(runner.callOrder).toContain('E');
    expect(events.statuses).toEqual([{ status: 'running' }, { status: 'waiting' }]);

    runner.resolveGate('B', { output: 'approved' });
    expect(await run).toEqual({ status: 'completed' });
  });

  it('a join behind a parked step and a finished sibling starts only after the verdict', async () => {
    const runner = makeGatedRunner({ gate: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('S'), trigger('gate'), trigger('side'), trigger('join')],
        [edge('e1', 'S', 'gate'), edge('e2', 'S', 'side'), edge('e3', 'gate', 'join'), edge('e4', 'side', 'join')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);

    expect(await outcomeAfterFlush(run)).toBe('open');
    expect(runner.callOrder).toEqual(['S', 'gate', 'side']);

    runner.resolveGate('gate', { output: 'approved' });
    expect(await run).toEqual({ status: 'completed' });
    expect(runner.callOrder.at(-1)).toBe('join');
  });

  it('a stall beside a parked step is reported only after the verdict', async () => {
    const runner = makeGatedRunner({ gate: { waits: true }, x: { holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('S'), trigger('gate'), trigger('x'), trigger('a'), trigger('b')],
        [
          edge('e1', 'S', 'gate'),
          edge('e2', 'S', 'x'),
          edge('e3', 'x', 'a'),
          edge('e4', 'a', 'b'),
          edge('e5', 'b', 'a'),
        ],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    // x completes while gate waits, so the runner checks whether the run is over with gate still parked.
    runner.release('x');

    expect(await outcomeAfterFlush(run)).toBe('open');
    expect(events.events.some((event) => event.type === 'execution_failed')).toBe(false);

    runner.resolveGate('gate', { output: 'approved' });
    expect(await run).toEqual({
      status: 'failed',
      error: { message: 'Workflow stalled: nodes never became ready: a, b' },
    });
  });

  it('a step starts while a slower sibling still runs', async () => {
    const runner = makeRunner({ B: { holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );
    await flush();

    expect(events.events).toContainEqual({ type: 'node_completed', nodeId: 'D', payload: { output: 'out-D' } });

    runner.release('B');
    expect(await run).toEqual({ status: 'completed' });
  });

  it('node_skipped follows its completion while a slower sibling still runs', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, Slow: { holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('S'), trigger('D'), trigger('Slow'), trigger('L'), trigger('M')],
        [edge('e1', 'S', 'D'), edge('e2', 'S', 'Slow'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Y')],
      ),
      runner.port,
      events.port,
    );
    await flush();

    expect(skipsFrom(events.events)).toEqual([{ nodeId: 'M', reason: 'branch_not_taken' }]);
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'Slow')).toBe(false);

    runner.release('Slow');
    expect(await run).toEqual({ status: 'completed' });
  });

  it('a step reads its ancestors only', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );

    const trail = events.events.map((event) => `${event.type}:${event.nodeId ?? '-'}`);
    expect(trail.filter((entry) => entry === 'node_completed:B' || entry === 'node_started:D')).toEqual([
      'node_completed:B',
      'node_started:D',
    ]);
    expect(runner.contexts.D).toEqual({ A: 'out-A', C: 'out-C' });
    expect(startedPayload(events.events, 'D')).toEqual({ config: {}, visibleNodeIds: ['A', 'C'] });
  });

  it('visible outputs follow definition order', async () => {
    const runner = makeRunner();
    const events = makeEvents();

    await runGraph(
      makeInput(
        [start('A'), trigger('C'), trigger('B'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );

    expect(startedPayload(events.events, 'D')).toEqual({ config: {}, visibleNodeIds: ['A', 'C', 'B'] });
  });

  it('dead ends are reported in definition order', async () => {
    const runner = makeRunner({ B: { output: 'b', nextPort: 'gone-b' }, C: { output: 'c', nextPort: 'gone-c' } });
    const events = makeEvents();

    const outcome = await runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'C'), edge('e2', 'A', 'B')]),
      runner.port,
      events.port,
    );

    expect(outcome).toEqual({
      status: 'incomplete',
      deadEnds: [
        { nodeId: 'B', port: 'gone-b' },
        { nodeId: 'C', port: 'gone-c' },
      ],
    });
  });

  it('events of parallel branches appear as the branches progress', async () => {
    const runner = makeGatedRunner({ B: { waits: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D'), trigger('E')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'B', 'D'), edge('e4', 'C', 'E')],
      ),
      runner.port,
      events.port,
    );
    await runner.whenParked(1);
    runner.resolveGate('B', { output: 'approved' });
    await run;

    const trail = events.events.map((event) => `${event.type}:${event.nodeId ?? '-'}`);
    expect(trail.filter((entry) => entry === 'node_completed:B' || entry === 'node_completed:E')).toEqual([
      'node_completed:E',
      'node_completed:B',
    ]);
  });

  it('a fatal failure: nothing new starts, running steps finish and are logged', async () => {
    const runner = makeRunner({ B: { throws: 'boom' }, C: { holds: true } });
    const events = makeEvents();

    const run = runGraph(
      makeInput(
        [start('A'), trigger('B'), trigger('C'), trigger('D')],
        [edge('e1', 'A', 'B'), edge('e2', 'A', 'C'), edge('e3', 'C', 'D')],
      ),
      runner.port,
      events.port,
    );
    await flush();
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(true);
    runner.release('C');
    const outcome = await run;

    expect(outcome).toEqual({ status: 'failed', error: { message: 'boom' } });
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'C')).toBe(true);
    expect(runner.callOrder).not.toContain('D');
    expect(skipsFrom(events.events)).toEqual([]);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a step already started when the failure lands runs to its end', async () => {
    const runner = makeRunner({ B: { throws: 'boom' } });
    const events = makeEvents();
    let releaseStart: (() => void) | undefined;
    const startHeld = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_started' && nodeId === 'C') await startHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
      runner.port,
      holding,
    );
    await flush();
    expect(events.events.some((event) => event.type === 'node_failed' && event.nodeId === 'B')).toBe(true);
    releaseStart?.();
    await run;

    expect(runner.callOrder).toContain('C');
    expect(events.events.some((event) => event.type === 'node_completed' && event.nodeId === 'C')).toBe(true);
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  it('a failing event write rejects the run once', async () => {
    const runner = makeRunner({ B: { throws: 'boom' }, C: { holds: true } });
    const events = makeEvents({ type: 'node_failed', nodeId: 'B', message: 'events table unreachable' });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    try {
      await expect(
        runGraph(
          makeInput([start('A'), trigger('B'), trigger('C')], [edge('e1', 'A', 'B'), edge('e2', 'A', 'C')]),
          runner.port,
          events.port,
        ),
      ).rejects.toThrow('events table unreachable');
      runner.release('C');
      await flush();

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a crash while a completion writes its skips is rethrown before the steps it made ready start', async () => {
    const runner = makeRunner({ D: { output: 'd', nextPort: 'X' }, Y: { holds: true, throws: 'boom' } });
    const events = makeEvents({ type: 'node_failed', nodeId: 'Y', message: 'events table unreachable' });
    let releaseSkip: (() => void) | undefined;
    const skipHeld = new Promise<void>((resolve) => {
      releaseSkip = resolve;
    });
    const holding: EventEmitterPort = {
      async emitEvent(executionId, type, payload, nodeId) {
        if (type === 'node_skipped' && nodeId === 'M') await skipHeld;
        return events.port.emitEvent(executionId, type, payload, nodeId);
      },
      updateStatus: events.port.updateStatus,
    };

    const run = runGraph(
      makeInput(
        [start('S'), trigger('D'), trigger('Y'), trigger('L'), trigger('M')],
        [edge('e1', 'S', 'D'), edge('e2', 'S', 'Y'), edge('e3', 'D', 'L', 'X'), edge('e4', 'D', 'M', 'Z')],
      ),
      runner.port,
      holding,
    );
    await flush();
    runner.release('Y');
    await flush();
    releaseSkip?.();

    await expect(run).rejects.toThrow('events table unreachable');
    await flush();
    expect(runner.callOrder).not.toContain('L');
  });

  it("two fatal failures: the first processed names the run's error, even when a step declared earlier fails later", async () => {
    const runner = makeRunner({ C1: { throws: 'declared first', holds: true }, C2: { throws: 'processed first' } });
    const events = makeEvents();

    const run = runGraph(
      makeInput([start('A'), trigger('C1'), trigger('C2')], [edge('e1', 'A', 'C1'), edge('e2', 'A', 'C2')]),
      runner.port,
      events.port,
    );
    await flush();
    runner.release('C1');
    const outcome = await run;

    expect(outcome).toEqual({ status: 'failed', error: { message: 'processed first' } });
    expect(events.events).toContainEqual({
      type: 'node_failed',
      nodeId: 'C1',
      payload: { error: { message: 'declared first' } },
    });
    expect(events.events.at(-1)?.type).toBe('execution_failed');
  });

  // Temporal fails workflow code that runs about 2 s without yielding, so the first step must start quickly.
  it('a chain of 6000 steps runs its first step without first listing every step’s ancestors', async () => {
    const ids = Array.from({ length: 6000 }, (_, index) => `n${index}`);
    const nodes = ids.map((id, index) => (index === 0 ? start(id) : trigger(id)));
    const edges = ids.slice(1).map((id, index) => edge(`e${index}`, ids[index]!, id));
    const runner = makeRunner({ n0: { throws: 'stop here' } });

    const begun = performance.now();
    const outcome = await runGraph(makeInput(nodes, edges), runner.port, makeEvents().port);

    expect(outcome).toEqual({ status: 'failed', error: { message: 'stop here' } });
    expect(performance.now() - begun).toBeLessThan(1000);
  });
});
