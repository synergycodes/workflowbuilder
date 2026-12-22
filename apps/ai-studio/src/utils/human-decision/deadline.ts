import { getHandleId } from '@workflowbuilder/sdk';

import type { DecisionDeadline } from '@workflow-builder/types/workflow-execution/decision-request';

import { isPlainObject } from '../is-plain-object';

export const EXPIRED_PORT = getHandleId({ handleType: 'source', innerId: 'expired' });

function deadlineOf(request: unknown): Record<string, unknown> | undefined {
  const deadline = isPlainObject(request) ? request['deadline'] : undefined;
  return isPlainObject(deadline) ? deadline : undefined;
}

export function deadlineAfterOf(request: unknown): string {
  const after = deadlineOf(request)?.['after'];
  return typeof after === 'string' ? after : '';
}

export function deadlinePortOf(request: unknown): string | undefined {
  const deadline = deadlineOf(request);
  const port = deadline?.['port'];
  return deadline?.['policy'] === 'route' && typeof port === 'string' && port.length > 0 ? port : undefined;
}

// The editor writes only `route`; a `reject` deadline set through the API keeps its policy when its period is edited.
export function withDeadlineAfter(request: Record<string, unknown>, after: string): Record<string, unknown> {
  const rest = { ...request };
  delete rest['deadline'];
  if (after.trim() === '') return rest;
  const deadline = deadlineOf(request);
  const routed: DecisionDeadline = { after, policy: 'route', port: EXPIRED_PORT };
  return { ...rest, deadline: deadline ? { ...deadline, after } : routed };
}
