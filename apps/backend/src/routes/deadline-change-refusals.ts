import type { ChangeNodeDeadlineRejection } from '@workflow-builder/execution-core/workflow';

import { refusalWriter } from './refusal-writer';

// Every code the due-time route refuses with, and its status. The one place a code is spelled out.
export const DEADLINE_CHANGE_REFUSAL_STATUS = {
  validation_error: 400,
  execution_not_found: 404,
  node_not_found: 404,
  execution_not_waiting: 409,
  node_not_waiting: 409,
  deadline_attempt_mismatch: 409,
  deadline_missing: 409,
  deadline_already_resolved: 409,
  deadline_change_delivery_timeout: 503,
} as const;

export type DeadlineChangeRefusalCode = keyof typeof DEADLINE_CHANGE_REFUSAL_STATUS;

// One entry per situation; several situations may answer with the same code.
// `{value}` is the one interpolation slot.
export const DEADLINE_CHANGE_REFUSALS = {
  body_invalid: { code: 'validation_error', message: 'Request body failed validation' },
  due_time_invalid: { code: 'validation_error', message: 'The due time is not one the engine can wait until' },
  execution_not_found: { code: 'execution_not_found', message: 'Execution not found' },
  execution_not_waiting: { code: 'execution_not_waiting', message: 'Execution is not waiting' },
  run_gone: { code: 'execution_not_waiting', message: 'Execution is no longer running' },
  node_not_found: { code: 'node_not_found', message: "No node '{value}' in this execution" },
  node_never_parked: { code: 'node_not_waiting', message: "Node '{value}' has not started waiting" },
  node_not_waiting: { code: 'node_not_waiting', message: "Node '{value}' is not waiting" },
  attempt_mismatch: {
    code: 'deadline_attempt_mismatch',
    message: 'The change names a wait that is not the current one',
  },
  deadline_missing: { code: 'deadline_missing', message: "Node '{value}' waits without a deadline" },
  deadline_already_resolved: {
    code: 'deadline_already_resolved',
    message: "A decision or the deadline has already closed the wait of node '{value}'",
  },
  delivery_timeout: {
    code: 'deadline_change_delivery_timeout',
    message:
      'The change was not confirmed within the deadline and may or may not have landed. Send it again: the same due time is recorded once.',
    headers: { 'Retry-After': '5' },
  },
} as const satisfies Record<
  string,
  { code: DeadlineChangeRefusalCode; message: string; headers?: Record<string, string> }
>;

export type DeadlineChangeRefusal = keyof typeof DEADLINE_CHANGE_REFUSALS;

// The route checked the node against the snapshot, so an unknown node is its own bug: it surfaces as 500.
export const DEADLINE_CHANGE_ENGINE_REFUSALS = {
  deadline_change_malformed: 'due_time_invalid',
  deadline_out_of_range: 'due_time_invalid',
  deadline_for_unknown_node: 'fault',
  node_not_waiting: 'node_not_waiting',
  deadline_missing: 'deadline_missing',
  deadline_already_resolved: 'deadline_already_resolved',
  run_not_found: 'run_gone',
  delivery_timeout: 'delivery_timeout',
} as const satisfies Record<ChangeNodeDeadlineRejection, DeadlineChangeRefusal | 'fault'>;

export const refuseDeadlineChange = refusalWriter(DEADLINE_CHANGE_REFUSALS, DEADLINE_CHANGE_REFUSAL_STATUS);
