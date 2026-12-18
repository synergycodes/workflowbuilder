import { CancelledFailure, WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker, bundleWorkflowCode } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TemporalWorkflowEngine } from '../src/client/index';
import {
  RUN_WORKFLOW_NAME,
  WorkflowBuilderPlugin,
  type WorkflowDefinition,
  type WorkflowExecutionInput,
  executionWorkflowId,
} from '../src/index';
import { changeNodeDeadlineUpdate, resolveNodeUpdate } from '../src/workflow/index';
import { acceptedUpdateIds, expectRejected, patchIds, waitUntil } from './fixtures/helpers';
import {
  BRANCH_BESIDE_GATE,
  FAILURE_BESIDE_DELAY,
  FAILURE_BESIDE_GATE,
  FAILURE_BESIDE_YIELDING_GATE,
  FAILURE_MESSAGE,
  HELD_BESIDE_GATE,
  type ParallelHarness,
  type ParallelTestNode,
  createParallelExecutors,
} from './fixtures/parallel-graph';
import { type RecordingStore, createRecordingStore } from './fixtures/recording-store';

function eventTypes(store: RecordingStore, nodeId?: string): string[] {
  return store.events.filter((event) => nodeId === undefined || event.nodeId === nodeId).map((event) => event.type);
}

// Written after node_waiting, so the gate is parked; releasing `fail` earlier could fail the run before it parks.
function whenWaiting(store: RecordingStore): Promise<void> {
  return waitUntil(() => store.statuses.some((entry) => entry.status === 'waiting'), 'the waiting status');
}

// Lands before the workflow has seen the failure, so what follows may reach the workflow on either side of it.
function whenFailed(store: RecordingStore): Promise<void> {
  return waitUntil(() => eventTypes(store, 'fail').includes('node_failed'), 'node_failed of the failing branch');
}

describe('parallel branches beside a parked gate', () => {
  let env: TestWorkflowEnvironment;
  let workflowBundle: { code: string };

  beforeAll(async () => {
    [workflowBundle, env] = await Promise.all([
      bundleWorkflowCode({ workflowsPath: fileURLToPath(new URL('fixtures/workflows.ts', import.meta.url)) }),
      TestWorkflowEnvironment.createLocal(),
    ]);
  }, 300_000);

  afterAll(async () => {
    await env?.teardown();
  });

  function createWorker(taskQueue: string, store: RecordingStore, harness: ParallelHarness): Promise<Worker> {
    const plugin = new WorkflowBuilderPlugin<ParallelTestNode>({ store, executors: harness.executors, taskQueue });
    return Worker.create({
      connection: env.nativeConnection,
      namespace: env.namespace,
      taskQueue: plugin.taskQueue,
      workflowBundle,
      plugins: [plugin],
    });
  }

  function startRun(taskQueue: string, definition: WorkflowDefinition<ParallelTestNode>) {
    const input: WorkflowExecutionInput<ParallelTestNode> = {
      workflowId: definition.workflowId,
      executionId: `${taskQueue}-execution`,
      definition,
      triggerPayload: {},
      variables: {},
      global: {},
    };
    return env.client.workflow.start(RUN_WORKFLOW_NAME, {
      taskQueue,
      workflowId: executionWorkflowId(input.executionId),
      args: [input],
    });
  }

  it('a branch beside a parked gate completes before the verdict', async () => {
    const taskQueue = 'parallel-branch-beside-gate';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, BRANCH_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    await worker.runUntil(async () => {
      await waitUntil(
        () =>
          eventTypes(store, 'beyond').includes('node_completed') && eventTypes(store, 'gate').includes('node_waiting'),
        'beyond completed and gate parked',
      );
      expect(eventTypes(store, 'gate')).toEqual(['node_started', 'node_waiting']);

      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'approved' } }] });
      await handle.result();
    });

    expect(store.events.at(-1)?.type).toBe('execution_completed');
  }, 120_000);

  it('a new run records the event scheduler marker before any other', async () => {
    const taskQueue = 'parallel-scheduler-marker';
    const store = createRecordingStore();
    const handle = await startRun(taskQueue, BRANCH_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, createParallelExecutors());
    await worker.runUntil(async () => {
      await waitUntil(() => eventTypes(store, 'gate').includes('node_waiting'), 'gate parked');
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'approved' } }] });
      await handle.result();
    });

    expect(patchIds(await handle.fetchHistory())).toEqual(['wb-event-scheduler', 'wb-running-status-at-start']);
  }, 120_000);

  it('a fatal failure beside a parked gate: the gate still takes Updates and its verdict, then the run fails', async () => {
    const taskQueue = 'parallel-failure-beside-gate';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, FAILURE_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    let failure: unknown;
    await worker.runUntil(async () => {
      // Shutdown waits for held activities, so a failed assertion here must still release both.
      try {
        await whenWaiting(store);
        harness.releaseFail();
        harness.releaseHeld();
        await whenFailed(store);

        await handle.executeUpdate(changeNodeDeadlineUpdate, {
          args: [{ nodeId: 'gate', dueAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString() }],
        });
        await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'late' } }] });
      } finally {
        harness.releaseFail();
        harness.releaseHeld();
      }
      failure = await handle.result().then(
        () => 'unexpectedly completed',
        (error: unknown) => error,
      );
    });

    expect(failure).toBeInstanceOf(WorkflowFailedError);
    expect((failure as WorkflowFailedError).cause?.message).toBe(FAILURE_MESSAGE);
    expect(eventTypes(store, 'held')).toContain('node_completed');
    expect(eventTypes(store, 'gate')).toEqual([
      'node_started',
      'node_waiting',
      'node_deadline_changed',
      'node_completed',
    ]);
    expect(store.events.at(-1)?.type).toBe('execution_failed');
    expect(acceptedUpdateIds(await handle.fetchHistory())).toHaveLength(2);
  }, 120_000);

  it('a fatal failure beside a gate that yields: the wait and its deadline timer are dropped, late Updates meet node_not_waiting', async () => {
    const taskQueue = 'parallel-failure-beside-yielding-gate';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, FAILURE_BESIDE_YIELDING_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    let failure: unknown;
    await worker.runUntil(async () => {
      // Shutdown waits for held activities, so a failed assertion here must still release both.
      try {
        await whenWaiting(store);
        harness.releaseFail();
        // Written once the gate is dropped; `held` keeps the run open for the Updates.
        await waitUntil(() => store.statuses.at(-1)?.status === 'running', 'the running status after waiting');

        await expectRejected(
          handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'late' } }] }),
          'node_not_waiting',
        );
        await expectRejected(
          handle.executeUpdate(changeNodeDeadlineUpdate, {
            args: [{ nodeId: 'gate', dueAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString() }],
          }),
          'node_not_waiting',
        );
      } finally {
        harness.releaseFail();
        harness.releaseHeld();
      }
      failure = await handle.result().then(
        () => 'unexpectedly completed',
        (error: unknown) => error,
      );
    });

    expect(failure).toBeInstanceOf(WorkflowFailedError);
    expect((failure as WorkflowFailedError).cause?.message).toBe(FAILURE_MESSAGE);
    expect(eventTypes(store, 'gate')).toEqual(['node_started', 'node_waiting']);
    expect(store.events.at(-1)?.type).toBe('execution_failed');
    const history = await handle.fetchHistory();
    expect(acceptedUpdateIds(history)).toEqual([]);
    expect((history.events ?? []).filter((event) => event.timerCanceledEventAttributes)).toHaveLength(1);
  }, 120_000);

  it('a fatal failure beside a waiting Delay fails the run without sitting out the period: the Delay and its timer are dropped, a later due-time change meets node_not_waiting', async () => {
    const taskQueue = 'parallel-failure-beside-delay';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, FAILURE_BESIDE_DELAY);

    const worker = await createWorker(taskQueue, store, harness);
    let failure: unknown;
    await worker.runUntil(async () => {
      // Shutdown waits for held activities, so a failed assertion here must still release both.
      try {
        await whenWaiting(store);
        harness.releaseFail();
        await waitUntil(() => store.statuses.at(-1)?.status === 'running', 'the running status after waiting');

        await expectRejected(
          handle.executeUpdate(changeNodeDeadlineUpdate, {
            args: [{ nodeId: 'delay', dueAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString() }],
          }),
          'node_not_waiting',
        );
      } finally {
        harness.releaseFail();
        harness.releaseHeld();
      }
      failure = await handle.result().then(
        () => 'unexpectedly completed',
        (error: unknown) => error,
      );
    });

    expect(failure).toBeInstanceOf(WorkflowFailedError);
    expect((failure as WorkflowFailedError).cause?.message).toBe(FAILURE_MESSAGE);
    expect(eventTypes(store, 'delay')).toEqual(['node_started', 'node_waiting']);
    const history = await handle.fetchHistory();
    expect((history.events ?? []).filter((event) => event.timerCanceledEventAttributes)).toHaveLength(1);
    expect((history.events ?? []).filter((event) => event.timerFiredEventAttributes)).toHaveLength(0);
  }, 120_000);

  it('cancel while a gate is parked and a branch runs', async () => {
    const taskQueue = 'parallel-cancel-beside-gate';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, HELD_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    let failure: unknown;
    await worker.runUntil(async () => {
      try {
        await whenWaiting(store);
        await handle.cancel();
      } finally {
        harness.releaseHeld();
      }
      failure = await handle.result().then(
        () => 'unexpectedly completed',
        (error: unknown) => error,
      );
    });

    expect(failure).toBeInstanceOf(WorkflowFailedError);
    expect((failure as WorkflowFailedError).cause).toBeInstanceOf(CancelledFailure);
    expect(store.statuses.at(-1)?.status).toBe('cancelled');
    expect(eventTypes(store).filter((type) => type === 'execution_cancelled')).toHaveLength(1);
    expect(eventTypes(store, 'gate')).not.toContain('node_failed');
  }, 120_000);

  it('a cancel while the gate waits in a failing run closes the run cancelled', async () => {
    const taskQueue = 'parallel-cancel-in-failing-run';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, FAILURE_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    let failure: unknown;
    await worker.runUntil(async () => {
      try {
        await whenWaiting(store);
        harness.releaseFail();
        await whenFailed(store);
        await handle.cancel();
      } finally {
        harness.releaseFail();
        harness.releaseHeld();
      }
      failure = await handle.result().then(
        () => 'unexpectedly completed',
        (error: unknown) => error,
      );
    });

    expect(failure).toBeInstanceOf(WorkflowFailedError);
    expect((failure as WorkflowFailedError).cause).toBeInstanceOf(CancelledFailure);
    expect(store.statuses.at(-1)?.status).toBe('cancelled');
    expect(eventTypes(store).filter((type) => type === 'execution_cancelled')).toHaveLength(1);
    expect(eventTypes(store)).not.toContain('execution_failed');
    expect(eventTypes(store, 'gate')).not.toContain('node_failed');
  }, 120_000);

  it('a verdict after the run failed is refused as for a closed run', async () => {
    const taskQueue = 'parallel-verdict-after-failure';
    const store = createRecordingStore();
    const harness = createParallelExecutors();
    const handle = await startRun(taskQueue, FAILURE_BESIDE_GATE);

    const worker = await createWorker(taskQueue, store, harness);
    await worker.runUntil(async () => {
      try {
        await whenWaiting(store);
      } finally {
        harness.releaseFail();
        harness.releaseHeld();
      }
      await whenFailed(store);
      await handle.executeUpdate(resolveNodeUpdate, { args: [{ nodeId: 'gate', resolution: { output: 'approved' } }] });
      await expect(handle.result()).rejects.toBeInstanceOf(WorkflowFailedError);
    });

    const engine = new TemporalWorkflowEngine<ParallelTestNode>({ client: env.client, taskQueue });
    expect(
      await engine.resolveNode({
        executionId: `${taskQueue}-execution`,
        nodeId: 'gate',
        resolution: { output: 'late' },
      }),
    ).toMatchObject({ error: { code: 'run_not_found' } });
  }, 120_000);
});
