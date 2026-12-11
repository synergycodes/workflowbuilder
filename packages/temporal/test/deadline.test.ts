// A deadline on a parked node, on the time-skipping test server: time moves only while a test awaits
// a result or calls env.sleep. The verdict-at-expiry cases run on createLocal() with a 2 s deadline:
// that server rejects the next task completion after an Update that arrived during the timer's task.
import { WorkflowFailedError, WorkflowUpdateStage } from '@temporalio/client';
import { defaultPayloadConverter } from '@temporalio/common';
import type { History } from '@temporalio/common/lib/proto-utils';
import { tsToMs } from '@temporalio/common/lib/time';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker, bundleWorkflowCode } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TemporalWorkflowEngine } from '../src/client/index';
import {
  type CompletedNodeExecution,
  RUN_WORKFLOW_NAME,
  WorkflowBuilderPlugin,
  type WorkflowDefinition,
  type WorkflowExecutionInput,
  executionWorkflowId,
} from '../src/index';
import { MAX_DURATION_MS, type WaitingDeadline } from '../src/workflow/core-contract';
import { changeNodeDeadlineUpdate, resolveNodeUpdate } from '../src/workflow/index';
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

function deadlineChanges(store: RecordingStore, nodeId: string) {
  return store.events.filter((event) => event.type === 'node_deadline_changed' && event.nodeId === nodeId);
}

function dueAtMsOf(store: RecordingStore, nodeId: string): number {
  return Date.parse(waitingPayload(store, nodeId)?.dueAt ?? '');
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function firedAtMs(history: History): number[] {
  return (history.events ?? [])
    .filter((event) => event.timerFiredEventAttributes)
    .map((event) => tsToMs(event.eventTime));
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

  function engineFor(taskQueue: string, testEnv = env, resolveTimeoutMs?: number) {
    const engine = new TemporalWorkflowEngine<PauseTestNode>({ client: testEnv.client, taskQueue, resolveTimeoutMs });
    return {
      changeDeadline: (nodeId: string, dueAt: string) =>
        engine.changeNodeDeadline({ executionId: `${taskQueue}-execution`, nodeId, dueAt }),
    };
  }

  // Sends each change once the one before it is accepted, while every node_deadline_changed write fails, then lets the writes land.
  async function changesWhileWritesRetry(taskQueue: string, offsetsMs: number[]) {
    const recording = createRecordingStore();
    let writesFail = true;
    const store: RecordingStore = {
      ...recording,
      async emitExecutionEvent(executionId, sequence, type, payload, nodeId) {
        if (writesFail && type === 'node_deadline_changed') throw new Error('store unavailable');
        await recording.emitExecutionEvent(executionId, sequence, type, payload, nodeId);
      },
    };
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }));
    const worker = await createWorker(taskQueue, store, createPauseExecutors());
    let announcedMs = 0;
    let results: unknown[] = [];
    await worker.runUntil(async () => {
      await whenAnnounced(recording, 'gate');
      announcedMs = dueAtMsOf(recording, 'gate');
      const updates = [];
      for (const offsetMs of offsetsMs) {
        updates.push(
          await handle.startUpdate(changeNodeDeadlineUpdate, {
            args: [{ nodeId: 'gate', dueAt: iso(announcedMs + offsetMs) }],
            waitForStage: WorkflowUpdateStage.ACCEPTED,
          }),
        );
      }
      writesFail = false;
      results = await Promise.all(updates.map((update) => update.result()));
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      await handle.result();
    });
    return { announcedMs, results, changes: deadlineChanges(recording, 'gate').map((event) => event.payload) };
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

  it('an extension moves the expiry', async () => {
    let newDueAtMs = 0;
    let atTwoMinutes: History | undefined;
    const { harness, history } = await run(
      'deadline-extend',
      deadlineGateGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        newDueAtMs = dueAtMsOf(store, 'gate') + 4 * MINUTE;
        await expect(engineFor('deadline-extend').changeDeadline('gate', iso(newDueAtMs))).resolves.toEqual({
          dueAt: iso(newDueAtMs),
        });
        await env.sleep(2 * MINUTE);
        atTwoMinutes = await handle.fetchHistory();
      },
    );

    expect(timersFired(atTwoMinutes as History)).toBe(0);
    expect(harness.executed).toEqual(['start', 'gate', 'after-expiry']);
    const [firedMs] = firedAtMs(history);
    expect(firedMs).toBeGreaterThanOrEqual(newDueAtMs);
    expect(firedMs).toBeLessThan(newDueAtMs + MINUTE);
  }, 120_000);

  it('a shortening fires earlier', async () => {
    let newDueAtMs = 0;
    const { harness, history } = await run(
      'deadline-shorten',
      deadlineGateGraph({ afterMs: 5 * MINUTE, onExpiry: ROUTE_EXPIRY }),
      async (_handle, store) => {
        await whenAnnounced(store, 'gate');
        newDueAtMs = dueAtMsOf(store, 'gate') - 4 * MINUTE;
        await engineFor('deadline-shorten').changeDeadline('gate', iso(newDueAtMs));
      },
    );

    expect(harness.executed).toEqual(['start', 'gate', 'after-expiry']);
    expect(timersFired(history)).toBe(1);
    const [firedMs] = firedAtMs(history);
    expect(firedMs).toBeGreaterThanOrEqual(newDueAtMs);
    expect(firedMs).toBeLessThan(newDueAtMs + MINUTE);
  }, 120_000);

  it('a shortening into the past expires at once', async () => {
    const { store, harness, history } = await run(
      'deadline-into-past',
      deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (_handle, store) => {
        await whenAnnounced(store, 'gate');
        const pastMs = dueAtMsOf(store, 'gate') - 2 * HOUR;
        await expect(engineFor('deadline-into-past').changeDeadline('gate', iso(pastMs))).resolves.toEqual({
          dueAt: iso(pastMs),
        });
      },
    );

    expect(harness.executed).toEqual(['start', 'gate', 'after-expiry']);
    expect(timersStarted(history)).toBe(1);
    expect(timersFired(history)).toBe(0);
    const gateEvents = store.events.filter((event) => event.nodeId === 'gate').map((event) => event.type);
    expect(gateEvents).toEqual(['node_started', 'node_waiting', 'node_deadline_changed', 'node_completed']);
  }, 120_000);

  it('a change after expiry is refused with deadline_already_resolved', async () => {
    const afterExpiry = await run(
      'deadline-change-expired',
      twoDeadlineGatesGraph({ afterMs: MINUTE, onExpiry: ROUTE_EXPIRY }, { afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await Promise.all([whenAnnounced(store, 'gate-a'), whenAnnounced(store, 'gate-b')]);
        await env.sleep(MINUTE + 1000);
        await whenCompleted(store, 'gate-a');
        await expect(
          engineFor('deadline-change-expired').changeDeadline('gate-a', iso(Date.now() + HOUR)),
        ).resolves.toMatchObject({ error: { code: 'deadline_already_resolved' } });
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-b', resolution: RESUMED }] });
      },
    );
    expect(ran(afterExpiry.harness, 'a-after-expiry')).toBe(1);
    expect(deadlineChanges(afterExpiry.store, 'gate-a')).toHaveLength(0);

    const afterVerdict = await run(
      'deadline-change-decided',
      twoDeadlineGatesGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }, { afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await Promise.all([whenAnnounced(store, 'gate-a'), whenAnnounced(store, 'gate-b')]);
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-a', resolution: RESUMED }] });
        await expect(
          engineFor('deadline-change-decided').changeDeadline('gate-a', iso(Date.now() + HOUR)),
        ).resolves.toMatchObject({ error: { code: 'deadline_already_resolved' } });
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-b', resolution: RESUMED }] });
      },
    );
    expect(ran(afterVerdict.harness, 'a-after-resume')).toBe(1);
    expect(deadlineChanges(afterVerdict.store, 'gate-a')).toHaveLength(0);
  }, 120_000);

  it('the same dueAt twice yields one node_deadline_changed', async () => {
    const { store } = await run(
      'deadline-same-twice',
      deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        const engine = engineFor('deadline-same-twice');
        const dueAt = iso(dueAtMsOf(store, 'gate') + 10 * MINUTE);
        await expect(engine.changeDeadline('gate', dueAt)).resolves.toEqual({ dueAt });
        await expect(engine.changeDeadline('gate', dueAt)).resolves.toEqual({ dueAt });
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      },
    );

    expect(deadlineChanges(store, 'gate')).toHaveLength(1);
  }, 120_000);

  it('a resend after a failed node_deadline_changed write records the change', async () => {
    const taskQueue = 'deadline-change-write-failed';
    const recording = createRecordingStore();
    let writesFail = true;
    const store: RecordingStore = {
      ...recording,
      async emitExecutionEvent(executionId, sequence, type, payload, nodeId) {
        if (writesFail && type === 'node_deadline_changed') throw new Error('store unavailable');
        await recording.emitExecutionEvent(executionId, sequence, type, payload, nodeId);
      },
    };
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }));
    const worker = await createWorker(taskQueue, store, createPauseExecutors());
    const engine = engineFor(taskQueue, env, 5 * MINUTE);
    let previousDueAt = '';
    let dueAt = '';
    await worker.runUntil(async () => {
      await whenAnnounced(recording, 'gate');
      previousDueAt = waitingPayload(recording, 'gate')?.dueAt ?? '';
      dueAt = iso(Date.parse(previousDueAt) - 10 * MINUTE);
      const [failed] = await Promise.all([engine.changeDeadline('gate', dueAt), env.sleep(MINUTE)]);
      expect(failed).toMatchObject({ error: { code: 'delivery_timeout' } });
      writesFail = false;
      await expect(engine.changeDeadline('gate', dueAt)).resolves.toEqual({ dueAt });
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      await handle.result();
    });

    expect(deadlineChanges(recording, 'gate').map((event) => event.payload)).toEqual([{ dueAt, previousDueAt }]);
  }, 120_000);

  it('a resend while the first write still retries records the change once', async () => {
    const { announcedMs, results, changes } = await changesWhileWritesRetry('deadline-change-resend-in-flight', [
      -10 * MINUTE,
      -10 * MINUTE,
    ]);

    const dueAt = iso(announcedMs - 10 * MINUTE);
    expect(results).toEqual([{ dueAt }, { dueAt }]);
    expect(changes).toEqual([{ dueAt, previousDueAt: iso(announcedMs) }]);
  }, 120_000);

  it("a change sent while the previous one's write still retries names that change as its previous due time", async () => {
    const { announcedMs, changes } = await changesWhileWritesRetry('deadline-change-behind-in-flight', [
      -10 * MINUTE,
      -20 * MINUTE,
    ]);

    expect(changes).toEqual([
      { dueAt: iso(announcedMs - 10 * MINUTE), previousDueAt: iso(announcedMs) },
      { dueAt: iso(announcedMs - 20 * MINUTE), previousDueAt: iso(announcedMs - 10 * MINUTE) },
    ]);
  }, 120_000);

  it('a change once the run has closed answers run_not_found', async () => {
    await run(
      'deadline-change-closed-run',
      deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      },
    );

    await expect(
      engineFor('deadline-change-closed-run').changeDeadline('gate', iso(Date.now() + HOUR)),
    ).resolves.toMatchObject({ error: { code: 'run_not_found' } });
  }, 120_000);

  it('a node without a deadline refuses the change with deadline_missing', async () => {
    const { store } = await run('deadline-change-missing', SINGLE_GATE_GRAPH, async (handle, store) => {
      await waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
      await expect(
        engineFor('deadline-change-missing').changeDeadline('gate', iso(Date.now() + HOUR)),
      ).resolves.toMatchObject({ error: { code: 'deadline_missing' } });
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'ok' } }] });
    });

    expect(deadlineChanges(store, 'gate')).toHaveLength(0);
  }, 120_000);

  it('node_deadline_changed carries dueAt and previousDueAt', async () => {
    let previousDueAt = '';
    let newDueAtMs = 0;
    const { store } = await run(
      'deadline-change-payload',
      deadlineGateGraph({ afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      async (handle, store) => {
        await whenAnnounced(store, 'gate');
        previousDueAt = waitingPayload(store, 'gate')?.dueAt ?? '';
        newDueAtMs = Date.parse(previousDueAt) + 30 * MINUTE;
        // The same instant written at +01:00 comes back, and is recorded, in UTC.
        const atPlusOne = iso(newDueAtMs + HOUR).replace('Z', '+01:00');
        await expect(engineFor('deadline-change-payload').changeDeadline('gate', atPlusOne)).resolves.toEqual({
          dueAt: iso(newDueAtMs),
        });
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: RESUMED }] });
      },
    );

    const [changed] = deadlineChanges(store, 'gate');
    expect(changed?.payload).toEqual({ dueAt: iso(newDueAtMs), previousDueAt });
  }, 120_000);

  it('a change and the timer in the same moment', async () => {
    const taskQueue = 'deadline-change-same-task';
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(taskQueue, deadlineGateGraph({ afterMs: 2000, onExpiry: ROUTE_EXPIRY }), localEnv);

    // No worker past the due time: TimerFired waits in history, and the Update joins the same task.
    const worker1 = await createWorker(taskQueue, store, harness, { maxCachedWorkflows: 0, testEnv: localEnv });
    await worker1.runUntil(
      waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status'),
    );
    await new Promise((resolve) => setTimeout(resolve, dueAtMsOf(store, 'gate') - Date.now() + 500));
    // Far enough ahead that a slow second worker still finds the new due time in the future.
    const newDueAt = iso(Date.now() + 10_000);
    const change = engineFor(taskQueue, localEnv, 60_000).changeDeadline('gate', newDueAt);
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const worker2 = await createWorker(taskQueue, store, harness, { testEnv: localEnv });
    await worker2.runUntil(handle.result());

    await expect(change).resolves.toEqual({ dueAt: newDueAt });
    expect(ran(harness, 'after-expiry')).toBe(1);
    expect(ran(harness, 'after-resume')).toBe(0);
    expect(deadlineChanges(store, 'gate')).toHaveLength(1);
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
    expect(timersStarted(history)).toBe(2);
    expect(firedAtMs(history)[1]).toBeGreaterThanOrEqual(Date.parse(newDueAt));
  }, 120_000);

  it('a change and the timer in the same moment: the timer first', async () => {
    const taskQueue = 'deadline-change-timer-first';
    const store = createRecordingStore();
    const harness = createPauseExecutors();
    const handle = await startRun(
      taskQueue,
      twoDeadlineGatesGraph({ afterMs: 2000, onExpiry: ROUTE_EXPIRY }, { afterMs: HOUR, onExpiry: ROUTE_EXPIRY }),
      localEnv,
    );

    const worker1 = await createWorker(taskQueue, store, harness, { maxCachedWorkflows: 0, testEnv: localEnv });
    await worker1.runUntil(
      waitUntil(
        () =>
          store.events.filter((event) => event.type === 'node_waiting').length === 2 &&
          store.statuses.some((entry) => entry.status === 'waiting'),
        'both nodes waiting',
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, dueAtMsOf(store, 'gate-a') - Date.now() + 500));

    // The timer's task runs alone before the change is sent, so the change meets a resolved node.
    const worker2 = await createWorker(taskQueue, store, harness, { testEnv: localEnv });
    await worker2.runUntil(async () => {
      await whenCompleted(store, 'gate-a');
      await expect(
        engineFor(taskQueue, localEnv).changeDeadline('gate-a', iso(Date.now() + HOUR)),
      ).resolves.toMatchObject({ error: { code: 'deadline_already_resolved' } });
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate-b', resolution: RESUMED }] });
      await handle.result();
    });

    expect(ran(harness, 'a-after-expiry')).toBe(1);
    expect(ran(harness, 'a-after-resume')).toBe(0);
    expect(deadlineChanges(store, 'gate-a')).toHaveLength(0);
    expect(timersFired(await handle.fetchHistory())).toBe(1);
  }, 120_000);
});
