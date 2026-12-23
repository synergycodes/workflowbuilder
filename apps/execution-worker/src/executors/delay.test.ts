import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ActivityRunnerPort,
  type ExecutionContext,
  type PermanentNodeExecutionError,
  type WaitingDeadline,
  type WorkflowExecutionInput,
  runGraph,
} from '@workflow-builder/execution-core';
import type { BaseNode, WorkflowEdgeDefinition } from '@workflow-builder/types/workflow-execution/execution-model';

import type { DelayNode, TriggerNode, VisualizeNode } from '../domain/ai-studio-nodes';
import { executeDelay } from './delay';
import { executeTrigger } from './trigger';
import { executeVisualize } from './visualize';

function delayNode(after?: string, id = 'delay-1'): DelayNode {
  return { id, type: 'ai-studio/delay', config: {}, ...(after === undefined ? {} : { delay: { after } }) };
}

function context(triggerPayload: Record<string, unknown> = {}): ExecutionContext {
  return { workflowId: 'wf', executionId: 'exec', triggerPayload, nodeOutputs: {}, variables: {}, global: {} };
}

function failureOf(node: DelayNode, runContext = context()) {
  try {
    executeDelay(node, runContext);
  } catch (error) {
    return error as PermanentNodeExecutionError;
  }
  throw new Error('expected a throw');
}

describe('executeDelay', () => {
  it('waits for a fixed period, yielding to a fatal failure, then completes with resolvedBy timer and no port', () => {
    expect(executeDelay(delayNode('2d'), context())).toStrictEqual({
      waiting: true,
      yieldsToFailure: true,
      deadline: { afterMs: 172_800_000, onExpiry: { output: { resolvedBy: 'timer' } } },
    });
  });

  it('resolves a period from the run data', () => {
    expect(executeDelay(delayNode('{{trigger.waitDays}}d'), context({ waitDays: 3 }))).toMatchObject({
      deadline: { afterMs: 259_200_000 },
    });
  });

  it('lets 0d through as a wait that resolves at once', () => {
    expect(executeDelay(delayNode('0d'), context())).toMatchObject({ deadline: { afterMs: 0 } });
  });

  it.each([
    ['a missing period', undefined],
    ['an empty one', ''],
    ['one that is not text', 2],
  ])('fails with deadline_invalid for %s', (_case, after) => {
    const error = failureOf(delayNode(after as string));

    expect(error.code).toBe('deadline_invalid');
    expect(error.message).toBe("Node 'delay-1' has an invalid period: it has none");
  });

  it('fails with deadline_invalid for a period left in `config`, which it never reads', () => {
    const node = { id: 'delay-1', type: 'ai-studio/delay', config: { after: '2d' } } as unknown as DelayNode;

    expect(failureOf(node).code).toBe('deadline_invalid');
  });

  it.each(['0', '-1d', 'soon', '2 d', '4000000d'])('fails with deadline_invalid for %j, naming it', (after) => {
    const error = failureOf(delayNode(after));

    expect(error.code).toBe('deadline_invalid');
    expect(error.classification).toBe('permanent');
    expect(error.message).toContain(after);
  });

  it('fails with deadline_invalid for a reference that resolves to a number without its unit', () => {
    expect(failureOf(delayNode('{{trigger.waitDays}}'), context({ waitDays: 3 })).code).toBe('deadline_invalid');
  });

  it('names the template, not the value it resolved to, which the run log would show unredacted', () => {
    const error = failureOf(delayNode('{{trigger.secret}}'), context({ secret: 'hunter2' }));

    expect(error.code).toBe('deadline_invalid');
    expect(error.message).toContain('{{trigger.secret}}');
    expect(error.message).not.toContain('hunter2');
  });

  it('keeps the template errors', () => {
    expect(failureOf(delayNode('{{trigger.missing}}d')).code).toBe('template_unresolved');
    expect(failureOf(delayNode('{{trigger.days!}}d')).code).toBe('template_malformed');
  });

  it('fails with deadline_invalid for braces resolveTemplate does not take as a reference', () => {
    // No namespace, so the text stays as written and is no duration.
    expect(failureOf(delayNode('{{waitDays}}d')).code).toBe('deadline_invalid');
  });
});

type WaitNode = BaseNode & { type: 'test/wait'; config: Record<string, never> };
type FlowNode = TriggerNode | DelayNode | WaitNode | VisualizeNode;

function end(id: string): VisualizeNode {
  return { id, type: 'ai-studio/visualize', config: {} };
}

function line(source: string, target: string): WorkflowEdgeDefinition {
  return { id: `${source}-${target}`, sourceNodeId: source, targetNodeId: target };
}

function input(nodes: FlowNode[], edges: WorkflowEdgeDefinition[]): WorkflowExecutionInput<FlowNode> {
  return {
    workflowId: 'wf',
    executionId: 'exec',
    definition: { workflowId: 'wf', nodes, edges },
    triggerPayload: {},
    variables: {},
    global: {},
  };
}

describe('a run with a Delay', () => {
  type Recorded = { type: string; nodeId?: string; payload?: unknown };

  const registry = {
    'ai-studio/trigger': executeTrigger,
    'ai-studio/delay': executeDelay,
    'test/wait': executeDelay,
    'ai-studio/visualize': executeVisualize,
  };
  const start: TriggerNode = { id: 'start', type: 'ai-studio/trigger', role: 'start', config: {} };

  let recorded: Recorded[];
  let parked: { nodeId: string; deadline?: WaitingDeadline }[];
  let abandoned: string[];
  let release: () => void;

  // No Temporal: the wait resolves when the test releases it, with the completion the executor gave for its deadline.
  const runner: ActivityRunnerPort<FlowNode> = {
    executeNode: async (node, runContext) => registry[node.type](node as never, runContext),
    awaitResolution: (nodeId, deadline) => {
      parked.push({ nodeId, deadline });
      return {
        resolution: new Promise((resolve) => {
          release = () => resolve(deadline?.onExpiry ?? { output: 'no deadline' });
        }),
        abandon: () => {
          abandoned.push(nodeId);
          return true;
        },
      };
    },
  };
  const events = {
    emitEvent: async (_executionId: string, type: string, payload?: unknown, nodeId?: string) => {
      recorded.push({ type, nodeId, payload });
    },
    updateStatus: async () => {},
  };

  const typesOf = (nodeId: string) => recorded.filter((event) => event.nodeId === nodeId).map((event) => event.type);
  const payloadOf = (nodeId: string, type: string) =>
    recorded.find((event) => event.nodeId === nodeId && event.type === type)?.payload;

  beforeEach(() => {
    recorded = [];
    parked = [];
    abandoned = [];
  });

  it('Trigger → Delay → End waits for the period, then completes, and the Delay leaves started, waiting and completed', async () => {
    const run = runGraph(
      input([start, delayNode('2d', 'delay'), end('end')], [line('start', 'delay'), line('delay', 'end')]),
      runner,
      events,
    );
    await vi.waitFor(() => expect(parked).toHaveLength(1));

    expect(parked[0]).toEqual({
      nodeId: 'delay',
      deadline: { afterMs: 172_800_000, onExpiry: { output: { resolvedBy: 'timer' } } },
    });
    expect(typesOf('end')).toEqual([]);

    release();

    expect(await run).toMatchObject({ status: 'completed' });
    expect(typesOf('delay')).toEqual(['node_started', 'node_waiting', 'node_completed']);
    expect(payloadOf('delay', 'node_completed')).toEqual({ output: { resolvedBy: 'timer' } });
    expect(typesOf('end')).toEqual(['node_started', 'node_completed']);
  });

  it('the reference executor registered under another type name waits for the period the node carries', async () => {
    const wait: WaitNode = { id: 'wait', type: 'test/wait', config: {}, delay: { after: '90m' } };
    const run = runGraph(
      input([start, wait, end('end')], [line('start', 'wait'), line('wait', 'end')]),
      runner,
      events,
    );
    await vi.waitFor(() => expect(parked).toHaveLength(1));

    expect(parked[0]).toEqual({
      nodeId: 'wait',
      deadline: { afterMs: 5_400_000, onExpiry: { output: { resolvedBy: 'timer' } } },
    });

    release();

    expect(await run).toMatchObject({ status: 'completed' });
    expect(typesOf('end')).toEqual(['node_started', 'node_completed']);
  });

  it('a branch beside a waiting Delay goes on: its End completes before the Delay is released', async () => {
    // start ─┬─▶ delay ─▶ end-a
    //        └─▶ end-b
    const run = runGraph(
      input(
        [start, delayNode('2d', 'delay'), end('end-a'), end('end-b')],
        [line('start', 'delay'), line('delay', 'end-a'), line('start', 'end-b')],
      ),
      runner,
      events,
    );
    await vi.waitFor(() => expect(typesOf('end-b')).toContain('node_completed'));

    expect(typesOf('end-a')).toEqual([]);

    release();

    expect(await run).toMatchObject({ status: 'completed' });
  });

  it('a fatal failure beside a waiting Delay fails the run at once: the Delay is dropped, not waited out', async () => {
    // start ─┬─▶ delay ─▶ end-a
    //        └─▶ boom, a Delay whose period fails once the other waits
    let fail!: () => void;
    const failing = new Promise<void>((resolve) => {
      fail = resolve;
    });
    const run = runGraph(
      input(
        [start, delayNode('2d', 'delay'), delayNode('soon', 'boom'), end('end-a')],
        [line('start', 'delay'), line('delay', 'end-a'), line('start', 'boom')],
      ),
      {
        ...runner,
        executeNode: async (node, runContext) => {
          if (node.id === 'boom') await failing;
          return runner.executeNode(node, runContext);
        },
      },
      events,
    );
    await vi.waitFor(() => expect(typesOf('delay')).toEqual(['node_started', 'node_waiting']));

    fail();

    expect(await run).toMatchObject({ status: 'failed' });
    expect(abandoned).toEqual(['delay']);
    expect(typesOf('delay')).toEqual(['node_started', 'node_waiting']);
    expect(typesOf('end-a')).toEqual([]);
  });
});
