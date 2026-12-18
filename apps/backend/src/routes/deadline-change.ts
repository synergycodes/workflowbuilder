import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import {
  type ExecutionStatus,
  TERMINAL_EXECUTION_STATUSES,
} from '@workflow-builder/types/workflow-execution/execution-events';

import type { AssertAuthorized, AuthResource } from '../auth';
import { database } from '../db/client';
import { executions } from '../db/schema';
import { workflowSnapshotSchema } from '../domain/mapper/snapshot-schema';
import { getWorkflowEngine } from '../engine';
import { countNodeWaits } from '../events/count-node-waits';
import { logger as backendLogger } from '../logger';
import type { BackendEnv } from './backend-env';
import { DEADLINE_CHANGE_ENGINE_REFUSALS, refuseDeadlineChange as refuse } from './deadline-change-refusals';
import { formatValidationDetails } from './snapshot-validation';

const logger = backendLogger.child({ component: 'deadline-change-route' });

const NOT_CHANGEABLE_STATUSES = new Set<string>([
  ...TERMINAL_EXECUTION_STATUSES,
  'cancelling' satisfies ExecutionStatus,
]);

// Strict: a misspelt attribute must not be dropped while the change still moves the due time.
const deadlineChangeBodySchema = z.strictObject({
  nodeId: z.string().min(1),
  attempt: z.int().min(1),
  dueAt: z.iso.datetime({ offset: true }),
});

// Expiring at once would reject the run in the timer's name, without the reason a person's reject requires.
const DUE_TIME_PAST_REJECTS =
  "A due time already past would reject the run; a person rejects with the node's reject action";

// zod reports unknown keys as one issue at the object; the answer names each key where it sits.
function bodyDetails(error: z.ZodError) {
  return error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys'
      ? issue.keys.map((key) => ({ path: [...issue.path, key], message: `Unknown key '${key}'`, code: issue.code }))
      : formatValidationDetails(new z.ZodError([issue])),
  );
}

export function createDeadlineChangeRoutes(assertAuthorized: AssertAuthorized): Hono<BackendEnv> {
  const routes = new Hono<BackendEnv>();

  routes.post('/:id/deadline-change', async (c) => {
    const executionId = c.req.param('id');

    // Read before authorization so the port can scope by the row; a deny thus wins over 404.
    const [execution] = await database.select().from(executions).where(eq(executions.id, executionId));
    const resource: AuthResource = execution
      ? {
          kind: 'execution',
          executionId: execution.id,
          attributes: { workflowId: execution.workflowId, tenantId: execution.tenantId, status: execution.status },
        }
      : { kind: 'execution', executionId };
    // Who may decide may also move the due time: no action of its own.
    await assertAuthorized(c, 'executions:decide', resource);

    if (!execution) return refuse(c, 'execution_not_found');
    if (NOT_CHANGEABLE_STATUSES.has(execution.status)) return refuse(c, 'execution_not_waiting');

    // The row's id, not the request's: the engine builds a case-sensitive workflow name from it.
    const { id: resolvedId } = execution;

    const parsedBody = z.safeParse(deadlineChangeBodySchema, await c.req.json());
    if (!parsedBody.success) {
      return refuse(c, 'body_invalid', { extra: { details: bodyDetails(parsedBody.error) } });
    }
    const { nodeId, attempt, dueAt } = parsedBody.data;

    const parsedSnapshot = z.safeParse(workflowSnapshotSchema, execution.workflowSnapshotJson);
    if (!parsedSnapshot.success) {
      logger.error('stored snapshot no longer parses', {
        executionId: resolvedId,
        error: { issues: formatValidationDetails(parsedSnapshot.error) },
      });
      throw new Error(`stored snapshot of execution ${resolvedId} no longer parses`);
    }
    const node = parsedSnapshot.data.nodes.find((candidate) => candidate.id === nodeId);
    if (node === undefined) return refuse(c, 'node_not_found', { value: nodeId });
    if (node.data.properties?.decisionRequest?.deadline?.policy === 'reject' && Date.parse(dueAt) <= Date.now()) {
      const details = [{ path: ['dueAt'], message: DUE_TIME_PAST_REJECTS, code: 'due_time_past_rejects' }];
      return refuse(c, 'body_invalid', { extra: { details } });
    }

    // Checked here, not atomic with delivery, as for a decision: the engine keys its waits by node id
    // alone (follow-up: decision-attempt-in-engine).
    const waits = await countNodeWaits(resolvedId, nodeId);
    if (waits === 0) return refuse(c, 'node_never_parked', { value: nodeId });
    if (waits !== attempt) return refuse(c, 'attempt_mismatch', { extra: { attempt: waits } });

    const engine = getWorkflowEngine();
    if (engine.changeNodeDeadline === undefined) throw new Error('the workflow engine cannot change a due time');
    const changedBy = c.var.caller?.subject;
    const result = await engine.changeNodeDeadline({
      executionId: resolvedId,
      nodeId,
      dueAt,
      ...(changedBy === undefined ? {} : { changedBy }),
    });
    if (result.error !== undefined) {
      const refusal = DEADLINE_CHANGE_ENGINE_REFUSALS[result.error.code];
      if (refusal === 'fault') {
        throw new Error(
          `engine refused the due time for node '${nodeId}': ${result.error.code}: ${result.error.message}`,
        );
      }
      if (refusal === 'due_time_invalid') {
        const details = [{ path: ['dueAt'], message: result.error.message, code: result.error.code }];
        return refuse(c, refusal, { extra: { details } });
      }
      return refuse(c, refusal, { value: nodeId });
    }

    logger.info('due time changed', { executionId: resolvedId, nodeId, attempt, dueAt: result.dueAt });
    return c.json({ executionId: resolvedId, nodeId, attempt, dueAt: result.dueAt });
  });

  return routes;
}
