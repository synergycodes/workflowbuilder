import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type AuthAction,
  AuthDeniedError,
  type AuthPort,
  type AuthResource,
  type AuthVariables,
  createAuthMiddleware,
  makeAssertAuthorized,
} from '../auth';
import { type TenantContext, createTenantMiddleware } from '../tenant';
import type { BackendEnv } from './backend-env';
import { createWorkflowsRoutes } from './workflows';

// ---- module mocks -----------------------------------------------------------
//
// Tests in this file exist to pin one thing: every route in
// `createWorkflowsRoutes` calls `assertAuthorized` with the correct action +
// resource shape, *before* touching the database, and a deny response stops
// the request without any DB work. They are not integration tests for the DB
// itself - those would need a real Postgres - so the database client is
// stubbed with a chainable proxy that returns whatever the test programs it
// to return.

const { databaseMock, getEngineMock, engineMock } = vi.hoisted(() => {
  return {
    databaseMock: {
      select: vi.fn(),
      insert: vi.fn(),
      update: vi.fn(),
    },
    engineMock: {
      submit: vi.fn(),
      cancel: vi.fn(),
    },
    getEngineMock: vi.fn(),
  };
});

vi.mock('../db/client', () => ({ database: databaseMock }));
vi.mock('../engine', () => ({ getWorkflowEngine: getEngineMock }));

// ---- helpers ----------------------------------------------------------------

/**
 * Build a chainable proxy that resolves to `value` when awaited and returns
 * itself for any method call. Drizzle queries are thenable chains
 * (`db.select().from(t).where(...).returning()` etc.), and the test only
 * cares about the awaited result, not the chain structure.
 */
function chainProxyHandler<T>(value: T): ProxyHandler<Promise<T>> {
  return {
    get(target, property, receiver) {
      if (property === 'then' || property === 'catch' || property === 'finally') {
        const v = Reflect.get(target, property, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      }
      return () => chainResolving(value);
    },
  };
}

function chainResolving<T>(value: T): Promise<T> {
  return new Proxy(Promise.resolve(value), chainProxyHandler(value));
}

function buildApp(port: AuthPort) {
  const app = new Hono<{ Variables: AuthVariables }>();
  app.use('*', createAuthMiddleware(port));
  app.onError((error, c) => {
    if (error instanceof AuthDeniedError) {
      if (!error.caller) {
        return c.json({ code: 'unauthenticated', message: 'Authentication required' }, 401);
      }
      return c.json({ code: 'forbidden', message: error.message }, 403);
    }
    return c.json({ code: 'internal_error', message: 'Internal server error' }, 500);
  });
  app.route('/api/workflows', createWorkflowsRoutes(makeAssertAuthorized(port)));
  return app;
}

function allowAll(spy: AuthPort['authorize']): AuthPort {
  return {
    identify: vi.fn(async () => null),
    authorize: spy,
  };
}

function denyAll(): AuthPort {
  return {
    identify: vi.fn(async () => null),
    authorize: vi.fn(async () => false),
  };
}

// buildApp plus the tenant middleware, so the execute route can read
// `c.var.tenant`. `tenant` is what the configured TenantContextPort resolves
// to (null = single-tenant reference default).
function buildAppWithTenant(port: AuthPort, tenant: TenantContext | null) {
  const app = new Hono<BackendEnv>();
  app.use('*', createAuthMiddleware(port));
  app.use('*', createTenantMiddleware({ resolve: vi.fn(async () => tenant) }));
  app.route('/api/workflows', createWorkflowsRoutes(makeAssertAuthorized(port)));
  return app;
}

// Capture what the execute route passes to `database.insert(...).values(...)`.
// The chainable proxy used elsewhere discards call arguments, so the row-stamp
// assertion needs a mock that records the values object.
function captureExecuteInsert(): { values?: Record<string, unknown> } {
  const captured: { values?: Record<string, unknown> } = {};
  databaseMock.insert.mockImplementation(() => ({
    values: (v: Record<string, unknown>) => {
      captured.values = v;
      return { returning: () => chainResolving([{ id: 'e-1', status: 'pending' }]) };
    },
  }));
  return captured;
}

const fakeWorkflow = {
  id: 'w-1',
  name: 'demo',
  draftJson: { nodes: [], edges: [] },
  publishedJson: null,
  publishedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

beforeEach(() => {
  vi.clearAllMocks();
  getEngineMock.mockReturnValue(engineMock);
});

// ---- per-route authorization pins ------------------------------------------

describe('createWorkflowsRoutes - authorize is called with the right shape per route', () => {
  it.each<{ method: string; path: string; body?: unknown; action: AuthAction; resource: AuthResource }>([
    {
      method: 'POST',
      path: '/api/workflows',
      body: { name: 'new' },
      action: 'workflows:create',
      resource: { kind: 'workflows' },
    },
    {
      method: 'GET',
      path: '/api/workflows',
      action: 'workflows:list',
      resource: { kind: 'workflows' },
    },
    {
      method: 'GET',
      path: '/api/workflows/w-1',
      action: 'workflows:read',
      resource: { kind: 'workflow', workflowId: 'w-1' },
    },
    {
      method: 'PATCH',
      path: '/api/workflows/w-1/draft',
      body: { draftJson: { nodes: [], edges: [] } },
      action: 'workflows:update',
      resource: { kind: 'workflow', workflowId: 'w-1' },
    },
    {
      method: 'POST',
      path: '/api/workflows/w-1/publish',
      action: 'workflows:publish',
      resource: { kind: 'workflow', workflowId: 'w-1' },
    },
    {
      method: 'POST',
      path: '/api/workflows/w-1/execute',
      body: { sourceVersion: 'draft' },
      action: 'workflows:execute',
      resource: { kind: 'workflow', workflowId: 'w-1' },
    },
  ])('$method $path -> assertAuthorized($action, $resource)', async ({ method, path, body, action, resource }) => {
    // Allow everything so the test can observe the call shape, then stub the
    // DB chain so the handler doesn't blow up after the auth check.
    const authorizeSpy = vi.fn(async () => true);
    const port = allowAll(authorizeSpy);
    const app = buildApp(port);

    databaseMock.select.mockReturnValue(chainResolving([fakeWorkflow]));
    databaseMock.insert.mockReturnValue(chainResolving([fakeWorkflow]));
    databaseMock.update.mockReturnValue(chainResolving([fakeWorkflow]));

    // For execute, the draftJson needs to be a valid snapshot or Zod rejects
    // before submit is called. The fixture above already satisfies that.

    await app.request(path, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    });

    expect(authorizeSpy).toHaveBeenCalledWith(null, action, resource);
  });
});

// ---- deny path: no DB work, response is 401 --------------------------------

describe('createWorkflowsRoutes - deny short-circuits before any DB access', () => {
  const cases: Array<{ method: string; path: string; body?: unknown }> = [
    { method: 'POST', path: '/api/workflows', body: { name: 'x' } },
    { method: 'GET', path: '/api/workflows' },
    { method: 'GET', path: '/api/workflows/w-1' },
    { method: 'PATCH', path: '/api/workflows/w-1/draft', body: { draftJson: {} } },
    { method: 'POST', path: '/api/workflows/w-1/publish' },
    { method: 'POST', path: '/api/workflows/w-1/execute', body: { sourceVersion: 'draft' } },
  ];

  it.each(cases)('$method $path -> 401 and DB untouched', async ({ method, path, body }) => {
    const app = buildApp(denyAll());

    const response = await app.request(path, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    });

    expect(response.status).toBe(401);
    expect(databaseMock.select).not.toHaveBeenCalled();
    expect(databaseMock.insert).not.toHaveBeenCalled();
    expect(databaseMock.update).not.toHaveBeenCalled();
    expect(engineMock.submit).not.toHaveBeenCalled();
    expect(engineMock.cancel).not.toHaveBeenCalled();
  });
});

describe('createWorkflowsRoutes - GET /:id', () => {
  it('answers 200 with the row', async () => {
    const app = buildApp(allowAll(vi.fn(async () => true)));
    databaseMock.select.mockReturnValue(chainResolving([fakeWorkflow]));

    const response = await app.request('/api/workflows/7c9e6679-7425-40de-944b-e07fc1f90ae7');

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 'w-1', name: 'demo' });
  });
});

// ---- tenant propagation on execute -----------------------------------------
//
// The resolved tenant is stamped onto the executions row (the worker's event
// subquery reads it back from there). It is deliberately NOT placed in the
// engine `variables` bag: no reference executor reads it, so `variables` stays
// empty regardless of whether a tenant was resolved.

function executeRequest(app: ReturnType<typeof buildAppWithTenant>) {
  return app.request('/api/workflows/w-1/execute', {
    method: 'POST',
    body: JSON.stringify({ sourceVersion: 'draft' }),
    headers: { 'content-type': 'application/json' },
  });
}

describe('createWorkflowsRoutes - execute propagates tenant identity', () => {
  it('stamps the resolved tenantId onto the execution row, not into variables', async () => {
    const app = buildAppWithTenant(allowAll(vi.fn(async () => true)), { tenantId: 'acme' });
    databaseMock.select.mockReturnValue(chainResolving([fakeWorkflow]));
    const insert = captureExecuteInsert();

    await executeRequest(app);

    expect(insert.values?.tenantId).toBe('acme');
    expect(engineMock.submit).toHaveBeenCalledWith(expect.objectContaining({ variables: {} }));
  });

  it('writes null tenantId in single-tenant mode', async () => {
    const app = buildAppWithTenant(allowAll(vi.fn(async () => true)), null);
    databaseMock.select.mockReturnValue(chainResolving([fakeWorkflow]));
    const insert = captureExecuteInsert();

    await executeRequest(app);

    expect(insert.values?.tenantId).toBeNull();
    expect(engineMock.submit).toHaveBeenCalledWith(expect.objectContaining({ variables: {} }));
  });
});

// ---- a start the engine does not take ----------------------------------------
//
// The chain proxy discards call arguments, so this mock records what reaches `.set()` and
// `.where()`, and the WHERE is asserted as rendered SQL.

const dialect = new PgDialect();

// `closed` is what `.returning()` yields: the row when the guard matched, nothing when the worker moved it first.
function captureExecuteUpdate(closed: () => Promise<{ id: string }[]> = async () => [{ id: 'e-1' }]): {
  set?: Record<string, unknown>;
  where?: SQL;
} {
  const captured: { set?: Record<string, unknown>; where?: SQL } = {};
  databaseMock.update.mockImplementation(() => ({
    set: (values: Record<string, unknown>) => {
      captured.set = values;
      return {
        where: (where: SQL) => {
          captured.where = where;
          return { returning: closed };
        },
      };
    },
  }));
  return captured;
}

function execute() {
  return executeRequest(buildAppWithTenant(allowAll(vi.fn(async () => true)), null));
}

describe('createWorkflowsRoutes - execute when the engine does not take the start', () => {
  beforeEach(() => {
    databaseMock.select.mockReturnValue(chainResolving([fakeWorkflow]));
    captureExecuteInsert();
  });

  it('closes the run as failed and answers 503 with a fixed message and the execution id', async () => {
    const transport = new Error('14 UNAVAILABLE: connect ECONNREFUSED 10.0.0.5:7233');
    engineMock.submit.mockRejectedValueOnce(new Error('Failed to start Workflow', { cause: transport }));
    const update = captureExecuteUpdate();

    const response = await execute();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: 'execution_start_failed',
      message: 'The execution engine did not accept the run',
      executionId: 'e-1',
    });
    expect(update.set).toMatchObject({
      status: 'failed',
      errorMessage: 'Failed to start Workflow: 14 UNAVAILABLE: connect ECONNREFUSED 10.0.0.5:7233',
    });
    expect(update.set?.finishedAt).toBeInstanceOf(Date);
  });

  it('closes the run only while it is still pending, or cancelling from a Stop sent during the start', async () => {
    engineMock.submit.mockRejectedValueOnce(new Error('unavailable'));
    const update = captureExecuteUpdate();

    await execute();

    const rendered = dialect.sqlToQuery(update.where!);
    expect(rendered.sql).toBe('("executions"."id" = $1 and "executions"."status" in ($2, $3))');
    expect(rendered.params).toEqual(['e-1', 'pending', 'cancelling']);
  });

  it('answers 202 when the worker already moved the run: the engine took the start without confirming it', async () => {
    engineMock.submit.mockRejectedValueOnce(new Error('Failed to start Workflow'));
    captureExecuteUpdate(async () => []);

    const response = await execute();

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      executionId: 'e-1',
      status: 'pending',
      streamUrl: '/api/executions/e-1/stream',
    });
  });

  it('still answers 503 with the execution id when closing the run fails', async () => {
    engineMock.submit.mockRejectedValueOnce(new Error('unavailable'));
    captureExecuteUpdate(async () => {
      throw new Error('connection terminated');
    });

    const response = await execute();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'execution_start_failed', executionId: 'e-1' });
  });

  it('answers 202 and writes nothing more when the engine takes the start', async () => {
    const response = await execute();

    expect(response.status).toBe(202);
    expect(databaseMock.update).not.toHaveBeenCalled();
  });
});

// ---- snapshot validation on publish and execute -----------------------------
// Never on draft save: a draft is legitimately mid-edit.

function snapshotWithDecisionActions(
  actions: unknown[],
  properties: Record<string, unknown> = {},
  request: Record<string, unknown> = {},
) {
  return {
    nodes: [
      { id: 'src', data: { type: 'product/any' } },
      {
        id: 'review',
        data: {
          type: 'product/any',
          properties: { decisionRequest: { version: 1, actions, schema: { type: 'object', properties }, ...request } },
        },
      },
    ],
    edges: [{ id: 'e1', source: 'src', target: 'review' }],
  };
}

const approve = { name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' };
const hold = { name: 'hold', label: 'Put on hold', effect: 'resume', port: 'held' };
const validDecisionSnapshot = snapshotWithDecisionActions([approve]);
const twoResumesSnapshot = snapshotWithDecisionActions([approve, hold]);
const sharedPortSnapshot = snapshotWithDecisionActions([approve, { ...hold, port: 'approved' }]);
const portlessResumeSnapshot = snapshotWithDecisionActions([{ name: 'approve', label: 'Approve', effect: 'resume' }]);
const reject = { name: 'reject', label: 'Reject', effect: 'reject', port: 'rejected' };
const routeDeadline = { after: '3d', policy: 'route', port: 'expired' };
const rejectDeadline = { after: '3d', policy: 'reject' };
const rejectDeadlineSnapshot = snapshotWithDecisionActions([approve, reject], {}, { deadline: rejectDeadline });
const routeDeadlineSnapshot = snapshotWithDecisionActions([approve], {}, { deadline: routeDeadline });
const invalidDeadlineSnapshot = snapshotWithDecisionActions(
  [approve],
  {},
  { deadline: { ...routeDeadline, after: '0s' } },
);

function delaySnapshot(properties: Record<string, unknown>) {
  return {
    nodes: [
      { id: 'src', data: { type: 'product/any' } },
      { id: 'wait', data: { type: 'test/wait', properties } },
    ],
    edges: [{ id: 'e1', source: 'src', target: 'wait' }],
  };
}

const wrongPeriodDelaySnapshot = delaySnapshot({ delay: { after: 'soon' } });

function decisionBehindDelaySnapshot({
  stepsInFront,
  proposalSourceNodeId,
}: {
  stepsInFront: 0 | 1 | 2;
  proposalSourceNodeId?: string;
}) {
  const review = {
    id: 'review',
    data: {
      type: 'product/any',
      properties: {
        decisionRequest: {
          version: 1,
          actions: [approve],
          schema: { type: 'object', properties: {} },
          ...(proposalSourceNodeId === undefined ? {} : { proposalSourceNodeId }),
        },
      },
    },
  };
  return {
    nodes: [
      { id: 'a', data: { type: 'product/any' } },
      { id: 'b', data: { type: 'product/any' } },
      { id: 'wait', data: { type: 'test/wait', properties: { delay: { after: '2d' } } } },
      review,
    ],
    edges: [
      ...(stepsInFront >= 1 ? [{ id: 'e-a', source: 'a', target: 'wait' }] : []),
      ...(stepsInFront === 2 ? [{ id: 'e-b', source: 'b', target: 'wait' }] : []),
      { id: 'e-review', source: 'wait', target: 'review' },
    ],
  };
}

type InvalidSnapshotBody = {
  code: string;
  details: { path: (string | number)[]; code?: string; domainCode?: string; params?: Record<string, string> }[];
};

function allowAllApp() {
  return buildApp(allowAll(vi.fn(async () => true)));
}

function publish(app: ReturnType<typeof buildApp>) {
  return app.request('/api/workflows/w-1/publish', { method: 'POST' });
}

function jsonRequest(app: ReturnType<typeof buildApp>, path: string, method: string, body: unknown) {
  return app.request(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
}

describe('createWorkflowsRoutes - snapshot validation on publish', () => {
  it('rejects a draft with a broken decision request and writes nothing', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: sharedPortSnapshot }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    const detail = body.details.find(
      (candidate) => candidate.path.join('.') === 'nodes.1.data.properties.decisionRequest.actions.1.port',
    );
    // Beside zod's `code` and the English message, the identifier a client keys on and its value.
    expect(detail).toMatchObject({ code: 'custom', domainCode: 'duplicate_port', params: { value: 'approved' } });
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('refuses a resume action without a port as a structural issue at the port, and writes nothing', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: portlessResumeSnapshot }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    const detail = body.details.find(
      (candidate) => candidate.path.join('.') === 'nodes.1.data.properties.decisionRequest.actions.0.port',
    );
    expect(detail).toMatchObject({ code: 'invalid_type' });
    expect(detail).not.toHaveProperty('domainCode');
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('refuses a rerun-source action that carries a port, naming the port', async () => {
    const askAgain = { name: 'ask-again', label: 'Ask again', effect: 'rerun-source', port: 'again' };
    databaseMock.select.mockReturnValue(
      chainResolving([{ ...fakeWorkflow, draftJson: snapshotWithDecisionActions([approve, askAgain]) }]),
    );

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    const detail = body.details.find(
      (candidate) => candidate.path.join('.') === 'nodes.1.data.properties.decisionRequest.actions.1.port',
    );
    expect(detail).toMatchObject({ code: 'custom', domainCode: 'port_not_allowed' });
    expect(detail?.params).toEqual({});
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it.each([
    { name: "'reject' with a reject action", draftJson: rejectDeadlineSnapshot, deadline: rejectDeadline },
    { name: "'route' with a port of its own", draftJson: routeDeadlineSnapshot, deadline: routeDeadline },
  ])('publishes and executes a deadline with $name', async ({ draftJson, deadline }) => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: draftJson }]));
    captureExecuteInsert();

    const publishResponse = await publish(allowAllApp());
    const executeResponse = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(publishResponse.status).toBe(200);
    expect(executeResponse.status).toBe(202);
    const submitted = engineMock.submit.mock.calls[0]?.[0] as {
      definition: { nodes: { id: string; decisionRequest?: { deadline?: unknown } }[] };
    };
    const review = submitted.definition.nodes.find((node) => node.id === 'review');
    expect(review?.decisionRequest?.deadline).toEqual(deadline);
  });

  it.each([
    {
      domainCode: 'deadline_policy',
      actions: [approve],
      deadline: { after: '3d', policy: 'escalate' },
      at: 'policy',
    },
    {
      domainCode: 'deadline_reject_action_missing',
      actions: [approve],
      deadline: rejectDeadline,
      at: 'policy',
    },
    {
      domainCode: 'deadline_port_required',
      actions: [approve],
      deadline: { after: '3d', policy: 'route' },
      at: 'port',
    },
    {
      domainCode: 'deadline_port_equals_action_port',
      actions: [approve],
      deadline: { ...routeDeadline, port: 'approved' },
      at: 'port',
    },
    {
      domainCode: 'deadline_port_not_allowed',
      actions: [approve, reject],
      deadline: { ...rejectDeadline, port: 'expired' },
      at: 'port',
    },
    { domainCode: 'deadline_format', actions: [approve], deadline: { ...routeDeadline, after: '0s' }, at: 'after' },
  ])('refuses $domainCode at the deadline and writes nothing', async ({ domainCode, actions, deadline, at }) => {
    const draftJson = snapshotWithDecisionActions(actions, {}, { deadline });
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    expect(body.details).toEqual([
      expect.objectContaining({
        path: ['nodes', 1, 'data', 'properties', 'decisionRequest', 'deadline', at],
        domainCode,
      }),
    ]);
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('publishes and executes a Delay with a valid period', async () => {
    const draftJson = delaySnapshot({ delay: { after: '2d' } });
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: draftJson }]));
    captureExecuteInsert();

    const publishResponse = await publish(allowAllApp());
    const executeResponse = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(publishResponse.status).toBe(200);
    expect(executeResponse.status).toBe(202);
  });

  it.each([
    { domainCode: 'deadline_format', properties: { delay: { after: 'soon' } }, at: ['delay', 'after'] },
    {
      domainCode: 'delay_with_decision_request',
      properties: {
        delay: { after: '2d' },
        decisionRequest: { version: 1, actions: [approve], schema: { type: 'object', properties: {} } },
      },
      at: ['decisionRequest'],
    },
  ])('refuses a Delay with $domainCode and writes nothing', async ({ domainCode, properties, at }) => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: delaySnapshot(properties) }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    expect(body.details).toEqual([
      expect.objectContaining({ path: ['nodes', 1, 'data', 'properties', ...at], domainCode }),
    ]);
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('publishes and executes a decision step behind a Delay with one step in front of it', async () => {
    const draftJson = decisionBehindDelaySnapshot({ stepsInFront: 1 });
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: draftJson }]));
    captureExecuteInsert();

    const publishResponse = await publish(allowAllApp());
    const executeResponse = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(publishResponse.status).toBe(200);
    expect(executeResponse.status).toBe(202);
  });

  it.each([{ name: 'no source' }, { name: 'the Delay as its source', proposalSourceNodeId: 'wait' }])(
    'refuses a decision step behind a Delay that several steps lead into, naming $name, and says to keep one step in front of the Delays',
    async ({ proposalSourceNodeId }) => {
      const draftJson = decisionBehindDelaySnapshot({ stepsInFront: 2, proposalSourceNodeId });
      databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));

      const response = await publish(allowAllApp());
      const body = (await response.json()) as InvalidSnapshotBody & { details: { message: string }[] };

      expect(response.status).toBe(400);
      expect(body.details).toEqual([
        expect.objectContaining({
          path: ['nodes', 3, 'data', 'properties', 'decisionRequest', 'proposalSourceNodeId'],
          domainCode: 'source_ambiguous',
          message:
            'several steps lead into this node, or into the Delays in front of it; name the step it judges in proposalSourceNodeId, with a line from that step straight into this node, or keep one step in front of the Delays',
        }),
      ]);
      expect(databaseMock.update).not.toHaveBeenCalled();
    },
  );

  it('publishes and executes a decision step behind a Delay that several steps lead into, once it names a step drawn straight into it', async () => {
    const snapshot = decisionBehindDelaySnapshot({ stepsInFront: 2, proposalSourceNodeId: 'a' });
    const draftJson = { ...snapshot, edges: [...snapshot.edges, { id: 'e-a-review', source: 'a', target: 'review' }] };
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: draftJson }]));
    captureExecuteInsert();

    const publishResponse = await publish(allowAllApp());
    const executeResponse = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(publishResponse.status).toBe(200);
    expect(executeResponse.status).toBe(202);
  });

  it('refuses a decision step behind a Delay that nothing leads into, and says to connect the step into the first Delay', async () => {
    const draftJson = decisionBehindDelaySnapshot({ stepsInFront: 0 });
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody & { details: { message: string }[] };

    expect(response.status).toBe(400);
    expect(body.details).toEqual([
      expect.objectContaining({
        path: ['nodes', 3, 'data', 'properties', 'decisionRequest', 'proposalSourceNodeId'],
        domainCode: 'source_missing',
        message:
          'nothing leads into this node, so it has nothing to judge; connect the step whose output it judges, or, when Delays stand in front, connect that step into the first of them',
      }),
    ]);
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('accepts a draft with a valid decision request and returns the row', async () => {
    const published = { ...fakeWorkflow, draftJson: validDecisionSnapshot, publishedJson: validDecisionSnapshot };
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: validDecisionSnapshot }]));
    databaseMock.update.mockReturnValue(chainResolving([published]));

    const response = await publish(allowAllApp());

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
    expect(await response.json()).toMatchObject({ id: 'w-1', publishedJson: validDecisionSnapshot });
  });

  it('accepts a draft whose decision request offers two resume actions on their own ports', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: twoResumesSnapshot }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: twoResumesSnapshot }]));

    const response = await publish(allowAllApp());

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });

  it('accepts a form whose properties carry no type, as JSON Schema allows', async () => {
    const draftJson = snapshotWithDecisionActions([approve], {
      status: { enum: ['open', 'closed'] },
      amount: { $ref: '#/$defs/money' },
      nickname: { type: ['string', 'null'] },
    });
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, publishedJson: draftJson }]));

    const response = await publish(allowAllApp());

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });

  it('still publishes a workflow without a draft, unvalidated', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: null }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: null }]));

    const response = await publish(allowAllApp());

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });

  // The falsy scalars used to short-circuit execute into published_version_missing while
  // publish went on to validate them; only null means "no version".
  it.each([
    { name: 'a broken decision request', draftJson: sharedPortSnapshot },
    { name: 'a decision request without a port', draftJson: portlessResumeSnapshot },
    { name: 'a decision request with a deadline publish refuses', draftJson: invalidDeadlineSnapshot },
    { name: 'a Delay with a wrong period', draftJson: wrongPeriodDelaySnapshot },
    {
      name: 'a decision step behind a Delay after a join',
      draftJson: decisionBehindDelaySnapshot({ stepsInFront: 2 }),
    },
    { name: 'an empty string', draftJson: '' },
    { name: 'zero', draftJson: 0 },
    { name: 'false', draftJson: false },
  ])('answers with the same body execute gives for $name', async ({ draftJson }) => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));

    const publishResponse = await publish(allowAllApp());
    const publishBody = await publishResponse.json();
    const executeResponse = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(executeResponse.status).toBe(400);
    expect(await executeResponse.json()).toEqual(publishBody);
    expect(databaseMock.insert).not.toHaveBeenCalled();
    expect(engineMock.submit).not.toHaveBeenCalled();
  });
});

describe('createWorkflowsRoutes - draft save never validates the snapshot', () => {
  it.each([
    { name: 'a broken decision request', draftJson: sharedPortSnapshot },
    { name: 'a deadline publish would refuse', draftJson: invalidDeadlineSnapshot },
  ])('stores a draft with $name', async ({ draftJson }) => {
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson }]));

    const response = await jsonRequest(allowAllApp(), '/api/workflows/w-1/draft', 'PATCH', { draftJson });

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });
});

// ---- own __proto__ keys in a stored draft -------------------------------------
// A draft is stored as sent, so it can carry one.

const poisonedDraft = JSON.parse(
  '{"nodes":[{"id":"n1","data":{"type":"product/any","properties":' +
    '{"__proto__":{"decisionRequest":{"version":99,"actions":[{"effect":"bogus"}],"schema":"x"}}}}}],"edges":[]}',
);

describe('createWorkflowsRoutes - own __proto__ key in the draft', () => {
  it('publish answers 400 invalid_snapshot pointing at the key and writes nothing', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: poisonedDraft }]));

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    expect(body.details.map((detail) => detail.path.join('.'))).toEqual(['nodes.0.data.properties.__proto__']);
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('draft save still stores it', async () => {
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: poisonedDraft }]));

    const response = await jsonRequest(allowAllApp(), '/api/workflows/w-1/draft', 'PATCH', {
      draftJson: poisonedDraft,
    });

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });
});

// ---- deeply nested drafts -----------------------------------------------------
// Depth is the client's to choose, and only the body limit caps it.

const DEEP = 20_000;

function deepDraft(leaf: string): unknown {
  return JSON.parse(
    '{"nodes":[{"id":"n1","data":{"type":"product/any","properties":{"deep":' +
      '['.repeat(DEEP) +
      leaf +
      ']'.repeat(DEEP) +
      '}}}],"edges":[]}',
  );
}

describe('createWorkflowsRoutes - a draft nested deeper than a call stack', () => {
  it('publishes a clean one', async () => {
    databaseMock.select.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: deepDraft('') }]));
    databaseMock.update.mockReturnValue(chainResolving([{ ...fakeWorkflow, draftJson: null }]));

    const response = await publish(allowAllApp());

    expect(response.status).toBe(200);
    expect(databaseMock.update).toHaveBeenCalledTimes(1);
  });

  it('refuses one hiding an own __proto__ key at the bottom, and points at it', async () => {
    databaseMock.select.mockReturnValue(
      chainResolving([{ ...fakeWorkflow, draftJson: deepDraft('{"__proto__":{}}') }]),
    );

    const response = await publish(allowAllApp());
    const body = (await response.json()) as InvalidSnapshotBody;

    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_snapshot');
    expect(body.details[0]?.path.slice(0, 5)).toEqual(['nodes', 0, 'data', 'properties', 'deep']);
    expect(body.details[0]?.path.at(-1)).toBe('__proto__');
    expect(databaseMock.update).not.toHaveBeenCalled();
  });

  it('answers execute the same way', async () => {
    databaseMock.select.mockReturnValue(
      chainResolving([{ ...fakeWorkflow, draftJson: deepDraft('{"__proto__":{}}') }]),
    );

    const response = await jsonRequest(allowAllApp(), '/api/workflows/w-1/execute', 'POST', {
      sourceVersion: 'draft',
    });

    expect(response.status).toBe(400);
    expect(((await response.json()) as InvalidSnapshotBody).code).toBe('invalid_snapshot');
    expect(engineMock.submit).not.toHaveBeenCalled();
  });
});
