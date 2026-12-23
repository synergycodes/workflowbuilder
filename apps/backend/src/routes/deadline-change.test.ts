import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangeNodeDeadlineRejection } from '@workflow-builder/execution-core/workflow';
import { TERMINAL_EXECUTION_STATUSES } from '@workflow-builder/types/workflow-execution/execution-events';

import {
  AuthDeniedError,
  type AuthPort,
  type AuthVariables,
  createAuthMiddleware,
  makeAssertAuthorized,
} from '../auth';
import { createDeadlineChangeRoutes } from './deadline-change';

const { databaseMock, getEngineMock, engineMock } = vi.hoisted(() => ({
  databaseMock: { select: vi.fn() },
  engineMock: { submit: vi.fn(), cancel: vi.fn(), resolveNode: vi.fn(), changeNodeDeadline: vi.fn() },
  getEngineMock: vi.fn(),
}));

vi.mock('../db/client', () => ({ database: databaseMock }));
vi.mock('../engine', () => ({ getWorkflowEngine: getEngineMock }));

function chainResolving<T>(value: T): Promise<T> {
  return new Proxy(Promise.resolve(value), {
    get(target, property, receiver) {
      if (property === 'then' || property === 'catch' || property === 'finally') {
        const v = Reflect.get(target, property, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      }
      return () => chainResolving(value);
    },
  });
}

function buildApp(
  authorize: AuthPort['authorize'] = vi.fn(async () => true),
  identify: AuthPort['identify'] = vi.fn(async () => null),
) {
  const port: AuthPort = { identify, authorize };
  const app = new Hono<{ Variables: AuthVariables }>();
  app.use('*', createAuthMiddleware(port));
  app.onError((error, c) =>
    error instanceof AuthDeniedError
      ? c.json({ code: 'unauthenticated', message: 'Authentication required' }, 401)
      : c.json({ code: 'internal_error', message: 'Internal server error' }, 500),
  );
  app.route('/api/executions', createDeadlineChangeRoutes(makeAssertAuthorized(port)));
  return app;
}

async function change(app: ReturnType<typeof buildApp>, body: unknown): Promise<Response> {
  return app.request('/api/executions/e-1/deadline-change', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

type Body = { code?: string; message?: string; details?: { path: (string | number)[] }[]; attempt?: number };

function bodyOf(response: Response): Promise<Body> {
  return response.json() as Promise<Body>;
}

// 1st select: the execution row (none when `execution` is undefined). 2nd: the wait count.
function program(execution?: unknown, waits = 1) {
  databaseMock.select.mockReturnValueOnce(chainResolving(execution === undefined ? [] : [execution]));
  databaseMock.select.mockReturnValue(chainResolving([{ waits }]));
}

const snapshot = {
  nodes: [
    { id: 'start-1', data: { type: 'product/any', properties: {} } },
    {
      id: 'review-1',
      data: {
        type: 'product/any',
        properties: {
          decisionRequest: {
            version: 1,
            actions: [{ name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' }],
            schema: { type: 'object', properties: {} },
            deadline: { after: '3d', policy: 'route', port: 'expired' },
          },
        },
      },
    },
  ],
  edges: [{ id: 'e1', source: 'start-1', target: 'review-1' }],
};

const waitingExecution = {
  id: 'e-1',
  workflowId: 'w-1',
  sourceVersion: 'published',
  workflowSnapshotJson: snapshot,
  status: 'waiting',
  tenantId: 'acme',
  triggerPayloadJson: null,
  startedAt: new Date(0),
  finishedAt: null,
  errorMessage: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const changeBody = { nodeId: 'review-1', attempt: 1, dueAt: '2026-12-14T10:00:00+01:00' };

beforeEach(() => {
  vi.clearAllMocks();
  getEngineMock.mockReturnValue(engineMock);
  engineMock.changeNodeDeadline.mockImplementation(async ({ dueAt }: { dueAt: string }) => ({
    dueAt: new Date(dueAt).toISOString(),
  }));
});

describe('POST /api/executions/:id/deadline-change', () => {
  it('passes the change to the engine and answers 200 with the due time the engine stored', async () => {
    program(waitingExecution);

    const response = await change(buildApp(), changeBody);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      executionId: 'e-1',
      nodeId: 'review-1',
      attempt: 1,
      dueAt: '2026-12-14T09:00:00.000Z',
    });
    expect(engineMock.changeNodeDeadline).toHaveBeenCalledWith({
      executionId: 'e-1',
      nodeId: 'review-1',
      dueAt: '2026-12-14T10:00:00+01:00',
    });
  });

  it("names the caller's subject as changedBy, and no one for an anonymous caller", async () => {
    program(waitingExecution);
    await change(
      buildApp(undefined, async () => ({ subject: 'user-42' })),
      changeBody,
    );
    program(waitingExecution);
    await change(buildApp(), changeBody);

    expect(engineMock.changeNodeDeadline.mock.calls.map(([input]) => input)).toEqual([
      { executionId: 'e-1', nodeId: 'review-1', dueAt: changeBody.dueAt, changedBy: 'user-42' },
      { executionId: 'e-1', nodeId: 'review-1', dueAt: changeBody.dueAt },
    ]);
  });

  it.each([
    { direction: 'later', dueAt: '2026-12-20T09:00:00.000Z' },
    { direction: 'earlier', dueAt: '2026-12-12T09:00:00.000Z' },
    { direction: 'in the past', dueAt: '2020-01-01T00:00:00.000Z' },
  ])('a due time $direction goes to the engine as sent and answers 200', async ({ dueAt }) => {
    program(waitingExecution);

    const response = await change(buildApp(), { ...changeBody, dueAt });

    expect(response.status).toBe(200);
    expect((await response.json()) as { dueAt: string }).toMatchObject({ dueAt });
    expect(engineMock.changeNodeDeadline).toHaveBeenCalledWith({ executionId: 'e-1', nodeId: 'review-1', dueAt });
  });

  it('moves the due time of a waiting Delay, a step that carries no decision request', async () => {
    const delay = {
      id: 'delay-1',
      data: { type: 'test/wait', properties: { label: 'Wait two days', delay: { after: '2d' } } },
    };
    program({ ...waitingExecution, workflowSnapshotJson: { ...snapshot, nodes: [...snapshot.nodes, delay] } });

    const response = await change(buildApp(), { ...changeBody, nodeId: 'delay-1' });

    expect(response.status).toBe(200);
    expect(engineMock.changeNodeDeadline).toHaveBeenCalledWith({
      executionId: 'e-1',
      nodeId: 'delay-1',
      dueAt: changeBody.dueAt,
    });
  });
});

function withRejectDeadline() {
  const [start, review] = snapshot.nodes;
  const request = review.data.properties.decisionRequest!;
  const reject = { name: 'reject', label: 'Reject', effect: 'reject', port: 'rejected', reasonRequired: true };
  const decisionRequest = {
    ...request,
    actions: [...request.actions, reject],
    deadline: { after: '3d', policy: 'reject' },
  };
  const node = { ...review, data: { ...review.data, properties: { decisionRequest } } };
  return { ...waitingExecution, workflowSnapshotJson: { ...snapshot, nodes: [start, node] } };
}

describe('POST /api/executions/:id/deadline-change - a reject deadline', () => {
  it('400 validation_error at dueAt for a due time already past, and the engine is never asked', async () => {
    program(withRejectDeadline());

    const response = await change(buildApp(), { ...changeBody, dueAt: '2020-01-01T00:00:00.000Z' });

    expect(response.status).toBe(400);
    const body = (await bodyOf(response)) as Body & { details: { path: string[]; code: string }[] };
    expect(body.code).toBe('validation_error');
    expect(body.details).toEqual([expect.objectContaining({ path: ['dueAt'], code: 'due_time_past_rejects' })]);
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });

  it('passes a due time still ahead to the engine', async () => {
    program(withRejectDeadline());

    const response = await change(buildApp(), { ...changeBody, dueAt: '2100-01-01T00:00:00.000Z' });

    expect(response.status).toBe(200);
  });
});

describe('POST /api/executions/:id/deadline-change - authorization', () => {
  it('asserts executions:decide with the row attributes the port scopes by', async () => {
    const authorize = vi.fn(async () => true);
    program(waitingExecution);

    await change(buildApp(authorize), changeBody);

    expect(authorize).toHaveBeenCalledWith(null, 'executions:decide', {
      kind: 'execution',
      executionId: 'e-1',
      attributes: { workflowId: 'w-1', tenantId: 'acme', status: 'waiting' },
    });
  });

  it('a deny wins over a missing row, and the engine is never asked', async () => {
    program();

    const response = await change(buildApp(vi.fn(async () => false)), changeBody);

    expect(response.status).toBe(401);
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });
});

describe('POST /api/executions/:id/deadline-change - the body', () => {
  it.each<{ name: string; body: unknown; path: string }>([
    { name: 'a missing nodeId', body: { attempt: 1, dueAt: changeBody.dueAt }, path: 'nodeId' },
    { name: 'an empty nodeId', body: { ...changeBody, nodeId: '' }, path: 'nodeId' },
    { name: 'a missing attempt', body: { nodeId: 'review-1', dueAt: changeBody.dueAt }, path: 'attempt' },
    { name: 'an attempt of 0', body: { ...changeBody, attempt: 0 }, path: 'attempt' },
    { name: 'a non-integer attempt', body: { ...changeBody, attempt: 1.5 }, path: 'attempt' },
    { name: 'a missing dueAt', body: { nodeId: 'review-1', attempt: 1 }, path: 'dueAt' },
    { name: 'a dueAt without a zone', body: { ...changeBody, dueAt: '2026-12-14T10:00:00' }, path: 'dueAt' },
    { name: 'a dueAt that is no time', body: { ...changeBody, dueAt: 'in three days' }, path: 'dueAt' },
    { name: 'an unknown attribute', body: { ...changeBody, timer: 'reminder' }, path: 'timer' },
  ])('400 validation_error at the key for $name', async ({ body, path }) => {
    program(waitingExecution);

    const response = await change(buildApp(), body);

    expect(response.status).toBe(400);
    const json = await bodyOf(response);
    expect(json.code).toBe('validation_error');
    expect(json.details?.map((detail) => detail.path.join('.'))).toEqual([path]);
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });
});

describe('POST /api/executions/:id/deadline-change - refusals before the engine', () => {
  it('404 execution_not_found when the row is missing', async () => {
    program();

    const response = await change(buildApp(), changeBody);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'execution_not_found', message: 'Execution not found' });
  });

  it.each([...TERMINAL_EXECUTION_STATUSES, 'cancelling'])(
    '409 execution_not_waiting on a %s run, before the body is read',
    async (status) => {
      program({ ...waitingExecution, status });

      const response = await change(buildApp(), { not: 'a change' });

      expect(response.status).toBe(409);
      expect(await bodyOf(response)).toMatchObject({ code: 'execution_not_waiting' });
      expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
    },
  );

  it('404 node_not_found for a node the snapshot does not have', async () => {
    program(waitingExecution);

    const response = await change(buildApp(), { ...changeBody, nodeId: 'ghost' });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'node_not_found', message: "No node 'ghost' in this execution" });
  });

  it('409 node_not_waiting for a node that has not started waiting', async () => {
    program(waitingExecution, 0);

    const response = await change(buildApp(), changeBody);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'node_not_waiting',
      message: "Node 'review-1' has not started waiting",
    });
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });

  it('409 deadline_attempt_mismatch carrying the current attempt, and the engine is never asked', async () => {
    program(waitingExecution, 1);

    const response = await change(buildApp(), { ...changeBody, attempt: 2 });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'deadline_attempt_mismatch',
      message: 'The change names a wait that is not the current one',
      attempt: 1,
    });
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });

  it('409 deadline_attempt_mismatch for an attempt older than the current one', async () => {
    program(waitingExecution, 2);

    const response = await change(buildApp(), { ...changeBody, attempt: 1 });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'deadline_attempt_mismatch', attempt: 2 });
    expect(engineMock.changeNodeDeadline).not.toHaveBeenCalled();
  });
});

describe('POST /api/executions/:id/deadline-change - the run id', () => {
  // Postgres accepts a non-canonical uuid and answers with the canonical row; the engine's workflow name is case-sensitive.
  it('delivers to the id the row carries, not the spelling the url used', async () => {
    const canonical = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    program({ ...waitingExecution, id: canonical });

    const response = await buildApp().request(`/api/executions/${canonical.toUpperCase()}/deadline-change`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(changeBody),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ executionId: canonical });
    expect(engineMock.changeNodeDeadline).toHaveBeenCalledWith(expect.objectContaining({ executionId: canonical }));
  });
});

describe("POST /api/executions/:id/deadline-change - the engine's answers", () => {
  it.each<{ engine: ChangeNodeDeadlineRejection; status: number; code: string }>([
    { engine: 'node_not_waiting', status: 409, code: 'node_not_waiting' },
    { engine: 'deadline_missing', status: 409, code: 'deadline_missing' },
    { engine: 'deadline_already_resolved', status: 409, code: 'deadline_already_resolved' },
    { engine: 'run_not_found', status: 409, code: 'execution_not_waiting' },
    { engine: 'delivery_timeout', status: 503, code: 'deadline_change_delivery_timeout' },
  ])('$engine answers $status $code', async ({ engine, status, code }) => {
    program(waitingExecution);
    engineMock.changeNodeDeadline.mockResolvedValueOnce({ error: { code: engine, message: 'from the engine' } });

    const response = await change(buildApp(), changeBody);

    expect(response.status).toBe(status);
    expect(await bodyOf(response)).toMatchObject({ code: code });
  });

  it('a delivery timeout asks for a retry in five seconds', async () => {
    program(waitingExecution);
    engineMock.changeNodeDeadline.mockResolvedValueOnce({ error: { code: 'delivery_timeout', message: 'late' } });

    const response = await change(buildApp(), changeBody);

    expect(response.headers.get('retry-after')).toBe('5');
    expect(await bodyOf(response)).toMatchObject({ message: expect.stringContaining('may or may not have landed') });
  });

  it.each<ChangeNodeDeadlineRejection>(['deadline_change_malformed', 'deadline_out_of_range'])(
    'the engine refusing the due time with %s answers 400 validation_error at dueAt',
    async (engine) => {
      program(waitingExecution);
      engineMock.changeNodeDeadline.mockResolvedValueOnce({ error: { code: engine, message: 'from the engine' } });

      const response = await change(buildApp(), changeBody);

      expect(response.status).toBe(400);
      const json = await bodyOf(response);
      expect(json.code).toBe('validation_error');
      expect(json.details?.map((detail) => detail.path.join('.'))).toEqual(['dueAt']);
    },
  );

  it("an unknown node from the engine is the route's own bug and answers 500", async () => {
    program(waitingExecution);
    engineMock.changeNodeDeadline.mockResolvedValueOnce({
      error: { code: 'deadline_for_unknown_node', message: 'no node' },
    });

    const response = await change(buildApp(), changeBody);

    expect(response.status).toBe(500);
  });
});
