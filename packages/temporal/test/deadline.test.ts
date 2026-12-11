// A deadline on a parked node, on the time-skipping test server: time moves only while a test awaits
// a result or calls env.sleep. The verdict-at-expiry cases run on createLocal() with a 2 s deadline:
// that server rejects the next task completion after an Update that arrived during the timer's task.
import { WorkflowFailedError } from '@temporalio/client';
import { defaultPayloadConverter } from '@temporalio/common';
import type { History } from '@temporalio/common/lib/proto-utils';
import { tsToMs } from '@temporalio/common/lib/time';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker, bundleWorkflowCode } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type CompletedNodeExecution,
  RUN_WORKFLOW_NAME,
  WorkflowBuilderPlugin,
  type WorkflowDefinition,
  type WorkflowExecutionInput,
  executionWorkflowId,
} from '../src/index';
import { MAX_DURATION_MS, type WaitingDeadline } from '../src/workflow/core-contract';
import { resolveNodeUpdate } from '../src/workflow/index';
import { expectRejected, waitUntil } from './fixtures/helpers';
import {
  type PauseHarness,
  type PauseTestNode,
  SINGLE_GATE_GRAPH,
  createPauseExecutors,
  deadlineGateGraph,
  twoDeadlineGatesGraph,
} from './fixtures/pause-graph';
import { type RecordingStore, createRecordingStore } from './fixtures/recording-store';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const ROUTE_EXPIRY: CompletedNodeExecution = { output: { expired: true, resolvedBy: 'timer' }, nextPort: 'expired' };
const RESUMED: CompletedNodeExecution = { output: 'resumed', nextPort: 'resumed' };

function timersStarted(history: History): number {
  return (history.events ?? []).filter((event) => event.timerStartedEventAttributes).length;
}

function timersFired(history: History): number {
  return (history.events ?? []).filter((event) => event.timerFiredEventAttributes).length;
}

function waitingPayload(store: RecordingStore, nodeId: string): { dueAt?: string } | undefined {
  return store.events.find((event) => event.type === 'node_waiting' && event.nodeId === nodeId)?.payload as
    | { dueAt?: string }
    | undefined;
}

function whenAnnounced(store: RecordingStore, nodeId: string): Promise<void> {
  return waitUntil(
    () => store.events.some((event) => event.type === 'node_waiting' && event.nodeId === nodeId),
    `node_waiting for ${nodeId}`,
  );
}

function whenCompleted(store: RecordingStore, nodeId: string): Promise<void> {
  return waitUntil(
    () => store.events.some((event) => event.type === 'node_completed' && event.nodeId === nodeId),
    `node_completed for ${nodeId}`,
  );
}

function ran(harness: PauseHarness, nodeId: string): number {
  return harness.executed.filter((id) => id === nodeId).length;
}

describe('deadline on a parked node', () => {
  let env: TestWorkflowEnvironment;
  let localEnv: TestWorkflowEnvironment;
  let workflowBundle: { code: string };

  beforeAll(async () => {
    [workflowBundle, env, localEnv] = await Promise.all([
      bundleWorkflowCode({ workflowsPath: fileURLToPath(new URL('fixtures/workflows.ts', import.meta.url)) }),
      TestWorkflowEnvironment.createTimeSkipping(),
      TestWorkflowEnvironment.createLocal(),
    ]);
  }, 300_000);

  afterAll(async () => {
    await Promise.all([env?.teardown(), localEnv?.teardown()]);
  });

  function createWorker(
    taskQueue: string,
    store: RecordingStore,
    harness: PauseHarness,
    { maxCachedWorkflows, testEnv = env }: { maxCachedWorkflows?: number; testEnv?: TestWorkflowEnvironment } = {},
  ): Promise<Worker> {
    const plugin = new WorkflowBuilderPlugin<PauseTestNode>({ store, executors: harness.executors, taskQueue });
    return Worker.create({
      connection: testEnv.nativeConnection,
      namespace: testEnv.namespace,
      taskQueue: plugin.taskQueue,
      workflowBundle,
      plugins: [plugin],
      maxCachedWorkflows,
    });
  }

  function startRun(taskQueue: string, definition: WorkflowDefinition<PauseTestNode>, testEnv = env) {
    const input: WorkflowExecutionInput<PauseTestNode> = {
      workflowId: definition.workflowId,
      executionId: `${taskQueue}-execution`,
      definition,
      triggerPayload: {},
      variables: {},
      global: {},
    };
    return testEnv.client.workflow.start(RUN_WORKFLOW_NAME, {
      taskQueue,
      workflowId: executionWorkflowId(input.executionId),
      args: [input],
    });
  }

  // Runs one graph to its end on a fresh worker; `drive` acts while the run is open.
  async function run(
    taskQueue: string,
    definition: WorkflowDefinition<PauseTestNode>,
    drive: (handle: Awaited<ReturnType<typeof startRun>>, store: RecordingStore) => Promise<void> = async () => {},
    testEnv = env,
  ) {
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(taskQueue, definition, testEnv);
    const worker = await createWorker(taskQueue, store, harness, { testEnv });
    await worker.runUntil(async () => {
      await drive(handle, store);
      await handle.result();
    });
    return { store, harness, history: await handle.fetchHistory() };
  }

  it('route: expires onto the expiry port with resolvedBy timer', async () => {
    const { store, harness, history } = await run(
      'deadline-route',
      deadlineGateGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }),
    );

    expect(harness.executed).toContain('after-expiry');
    expect(harness.executed).not.toContain('after-resume');
    expect(store.events.find((event) => event.type === 'node_completed' && event.nodeId === 'gate')?.payload).toEqual({
      output: ROUTE_EXPIRY.output,
      nextPort: ROUTE_EXPIRY.nextPort,
    });

    // Workflow time is the start of the task that parked the node, the task whose completion started the timer.
    const events = history.events ?? [];
    const timerAt = events.findIndex((event) => event.timerStartedEventAttributes);
    const taskStarted = events
      .slice(0, timerAt)
      .reverse()
      .find((event) => event.workflowTaskStartedEventAttributes);
    expect(waitingPayload(store, 'gate')?.dueAt).toBe(new Date(tsToMs(taskStarted?.eventTime) + MINUTE).toISOString());
  }, 120_000);

  it('reject: the run completes with outcome rejected by timer', async () => {
    const outcome = { value: 'rejected', resolvedBy: 'timer' };
    const { store, harness } = await run(
      'deadline-reject',
      deadlineGateGraph({
        afterMs: MINUTE,
        onExpiry: { output: { action: 'reject', resolvedBy: 'timer' }, nextPort: 'rejected', outcome },
      }),
    );

    expect(harness.executed).toEqual(['start', 'gate']);
    expect(store.statuses.at(-1)).toEqual({ status: 'completed', outcome });
  }, 120_000);

  it('an expiry that names no port lights every line out of the step', async () => {
    // Both lines carry a port; a completion without nextPort lights them all, as for a Delay.
    const expiry: CompletedNodeExecution = { output: { resolvedBy: 'timer' } };
    const { store, harness } = await run('deadline-no-port', deadlineGateGraph({ afterMs: MINUTE, onExpiry: expiry }));

    expect(harness.executed).toEqual(expect.arrayContaining(['after-resume', 'after-expiry']));
    expect(store.events.find((event) => event.type === 'node_completed' && event.nodeId === 'gate')?.payload).toEqual({
      output: { resolvedBy: 'timer' },
    });
    expect(store.statuses.at(-1)).toMatchObject({ status: 'completed' });
  }, 120_000);

  it('a verdict before the deadline wins and the timer never fires', async () => {
    const { harness, history } = await run(
      'deadline-verdict-first',
      deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      },
    );

    expect(harness.executed).toEqual(['start', 'gate', 'after-resume']);
    expect(timersStarted(history)).toBe(1);
    expect(timersFired(history)).toBe(0);
  }, 120_000);

  it("the deadline timer carries the step's label as its summary", async () => {
    const graph = deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY });
    const labelled = {
      ...graph,
      nodes: graph.nodes.map((node) => (node.id === 'gate' ? { ...node, label: 'Approve  the\nrefund' } : node)),
    };
    const { history } = await run(
      'deadline-timer-summary',
      labelled,
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      },
      localEnv,
    );

    const timer = (history.events ?? []).find((event) => event.timerStartedEventAttributes);
    expect(defaultPayloadConverter.fromPayload(timer?.userMetadata?.summary ?? {})).toBe('Approve the refund');
  }, 120_000);

  it('a verdict after expiry is refused with verdict_after_deadline', async () => {
    const { harness } = await run(
      'deadline-verdict-late',
      twoDeadlineGatesGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }, { afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await Promise.all([whenAnnounced(store, 'gate-a'), whenAnnounced(store, 'gate-b')]);
        await env.sleep(MINUTE + 1000);
        await whenCompleted(store, 'gate-a');
        await expectRejected(
          handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-a', resolution: RESUMED }] }),
          'verdict_after_deadline',
        );
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-b', resolution: RESUMED }] });
      },
    );

    expect(ran(harness, 'a-after-expiry')).toBe(1);
    expect(ran(harness, 'a-after-resume')).toBe(0);
    expect(ran(harness, 'b-after-resume')).toBe(1);
  }, 120_000);

  it('afterMs 0 resolves at once without a timer', async () => {
    const { harness, history } = await run('deadline-zero', deadlineGateGraph({ afterMs: 0, onExpiry: ROUTE_EXPIRY }));

    expect(harness.executed).toEqual(['start', 'gate', 'after-expiry']);
    expect(timersStarted(history)).toBe(0);
  }, 120_000);

  it.each([
    ['above the timer range', 'deadline-out-of-range', MAX_DURATION_MS + 1],
    ['that is missing', 'deadline-no-after', undefined],
  ])(
    'an afterMs %s fails the node before it parks',
    async (_, taskQueue, afterMs) => {
      const store = createRecordingStore();
      const handle = await startRun(
        taskQueue,
        deadlineGateGraph({ afterMs, onExpiry: ROUTE_EXPIRY } as WaitingDeadline),
      );
      const worker = await createWorker(taskQueue, store, createPauseExecutors());
      await worker.runUntil(expect(handle.result()).rejects.toBeInstanceOf(WorkflowFailedError));

      const failed = store.events.find((event) => event.type === 'node_failed' && event.nodeId === 'gate');
      expect(failed?.payload).toMatchObject({ error: { code: 'deadline_invalid' } });
      expect(store.events.some((event) => event.type === 'node_waiting')).toBe(false);
    },
    120_000,
  );

  it('a node without a deadline still starts no timer', async () => {
    let parked: History | undefined;
    const { harness } = await run('deadline-none', SINGLE_GATE_GRAPH, async (handle, store) => {
      await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
      parked = await handle.fetchHistory();
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'ok' } }] });
    });

    expect(harness.executed).toEqual(['start', 'gate', 'after']);
    expect(timersStarted(parked as History)).toBe(0);
  }, 120_000);

  it('verdict sent at the due instant', async () => {
    let refusal: unknown;
    const { harness } = await run(
      'deadline-due-instant',
      twoDeadlineGatesGraph({ afterMs: 2000, onExpiry: ROUTE_EXPIRY }, { afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await Promise.all([whenAnnounced(store, 'gate-a'), whenAnnounced(store, 'gate-b')]);
        const dueAtMs = Date.parse(waitingPayload(store, 'gate-a')?.dueAt ?? '');
        await localEnv.sleep(Math.max(0, dueAtMs - (await localEnv.currentTimeMs())));
        refusal = await handle
          .executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-a', resolution: RESUMED }] })
          .then(
            () => {},
            (error: unknown) => error,
          );
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-b', resolution: RESUMED }] });
      },
      localEnv,
    );

    expect(ran(harness, 'a-after-resume') + ran(harness, 'a-after-expiry')).toBe(1);
    if (ran(harness, 'a-after-expiry') === 1) {
      expect(refusal).toMatchObject({ cause: { type: 'verdict_after_deadline' } });
    } else {
      expect(refusal).toBeUndefined();
    }
  }, 120_000);

  it('a verdict and the timer in one workflow task: the verdict wins', async () => {
    const taskQueue = 'deadline-same-task';
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: 2000, onExpiry: ROUTE_EXPIRY }), localEnv);

    // No worker past the due time: TimerFired waits in history, and the Update joins the same task.
    const worker1 = await createWorker(taskQueue, store, harness, { maxCachedWorkflows: 0, testEnv: localEnv });
    await worker1.runUntil(
      waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status'),
    );
    const dueAtMs = Date.parse(waitingPayload(store, 'gate')?.dueAt ?? '');
    await new Promise((resolve) => setTimeout(resolve, dueAtMs - Date.now() + 500));
    const verdict = handle
      .executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] })
      .then(() => 'accepted');
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const worker2 = await createWorker(taskQueue, store, harness, { testEnv: localEnv });
    await worker2.runUntil(handle.result());

    await expect(verdict).resolves.toBe('accepted');
    expect(ran(harness, 'after-resume')).toBe(1);
    expect(ran(harness, 'after-expiry')).toBe(0);
    const history = await handle.fetchHistory();
    const events = history.events ?? [];
    const fired = events.findIndex((event) => event.timerFiredEventAttributes);
    const taskStarted = events.findIndex((event, index) => index > fired && event.workflowTaskStartedEventAttributes);
    const accepted = events.findIndex((event) => event.workflowExecutionUpdateAcceptedEventAttributes);
    expect(fired).toBeGreaterThan(-1);
    expect(accepted).toBeGreaterThan(taskStarted);
    expect(events.slice(taskStarted + 1, accepted).some((event) => event.workflowTaskStartedEventAttributes)).toBe(
      false,
    );
    expect(events.some((event) => event.timerCanceledEventAttributes)).toBe(false);
  }, 120_000);

  it('expires after a worker restart', async () => {
    const taskQueue = 'deadline-restart';
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }));

    // Uncached, so the timer's task is not routed to this worker's sticky queue, which the test server never times out.
    const worker1 = await createWorker(taskQueue, store, harness, { maxCachedWorkflows: 0 });
    // worker1 starts the timer; worker2, a fresh worker, takes the run from the history once it fires.
    await worker1.runUntil(async () => {
      while (timersStarted(await handle.fetchHistory()) === 0) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    });

    const worker2 = await createWorker(taskQueue, store, harness);
    await worker2.runUntil(handle.result());

    expect(harness.executed).toEqual(['start', 'gate', 'after-expiry']);
  }, 120_000);

  it('cancel during a pending deadline', async () => {
    const taskQueue = 'deadline-cancel';
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }));

    const worker = await createWorker(taskQueue, store, harness);
    await worker.runUntil(async () => {
      await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
      await handle.cancel();
      await expect(handle.result()).rejects.toBeInstanceOf(WorkflowFailedError);
      await env.sleep(MINUTE + 1000);
    });

    expect(store.statuses.at(-1)?.status).toBe('cancelled');
    expect(harness.executed).not.toContain('after-expiry');
  }, 120_000);

  it('two gates, two deadlines', async () => {
    let statusAfterFirstExpiry: string | undefined;
    const { harness } = await run(
      'deadline-two-gates',
      twoDeadlineGatesGraph(
        { afterMs: MINUTE, onExpiry: ROUTE_EXPIRY },
        { afterMs: 5 * MINUTE, onExpiry: ROUTE_EXPIRY },
      ),
      async (_handle, store) => {
        await Promise.all([whenAnnounced(store, 'gate-a'), whenAnnounced(store, 'gate-b')]);
        await env.sleep(MINUTE + 1000);
        await whenCompleted(store, 'gate-a');
        statusAfterFirstExpiry = store.statuses.at(-1)?.status;
      },
    );

    expect(statusAfterFirstExpiry).toBe('waiting');
    expect(ran(harness, 'a-after-expiry')).toBe(1);
    expect(ran(harness, 'b-after-expiry')).toBe(1);
  }, 120_000);
});
