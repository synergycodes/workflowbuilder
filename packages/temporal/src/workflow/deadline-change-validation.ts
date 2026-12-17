import { ApplicationFailure } from '@temporalio/workflow';

import { type DeadlineChangeRejection, MAX_DURATION_MS } from './core-contract';
import type { NodeWaitState } from './verdict-validation';

export const DEADLINE_CHANGE_REJECTION_MESSAGES = {
  not_an_object: {
    code: 'deadline_change_malformed',
    message: 'update input must be a { nodeId, dueAt, changedBy? } object',
  },
  node_id_blank: { code: 'deadline_change_malformed', message: 'nodeId must be a non-empty string' },
  due_at_invalid: {
    code: 'deadline_change_malformed',
    message: 'dueAt must be an ISO 8601 date and time with Z or an offset',
  },
  changed_by_blank: { code: 'deadline_change_malformed', message: 'changedBy must be a non-empty string when given' },
  unknown_node: { code: 'deadline_for_unknown_node', message: "no node '{value}' in this run" },
  not_waiting: { code: 'node_not_waiting', message: "node '{value}' is not waiting" },
  already_resolved: { code: 'deadline_already_resolved', message: "node '{value}' is already resolved" },
  missing: { code: 'deadline_missing', message: "node '{value}' waits without a due time" },
  out_of_range: { code: 'deadline_out_of_range', message: 'dueAt lies further ahead than a Temporal timer can wait' },
} as const satisfies Record<string, { code: DeadlineChangeRejection; message: string }>;

// A time without a zone names a different instant for every reader, so one is required. The
// expanded year is what toISOString writes past 9999, the only way to reach deadline_out_of_range.
const ISO_INSTANT = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Date.parse rolls 2026-02-30 over into March and T24:00 into the next day; neither is a time anyone meant.
function parseInstant(text: string): number {
  const match = ISO_INSTANT.exec(text);
  if (match === null) return Number.NaN;
  const [year, month, day, hour, minute, second = 0] = match.slice(1, 7).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && hour < 24 && minute < 60 && second < 60 ? Date.parse(text) : Number.NaN;
}

function reject(key: keyof typeof DEADLINE_CHANGE_REJECTION_MESSAGES, value?: string): ApplicationFailure {
  const { code, message } = DEADLINE_CHANGE_REJECTION_MESSAGES[key];
  return ApplicationFailure.nonRetryable(
    message.replace('{value}', () => value ?? ''),
    code,
  );
}

// Runs before acceptance, like validateVerdict: a throw rejects the change and writes nothing to history.
export function validateDeadlineChange(
  input: unknown,
  knownNodes: ReadonlySet<string>,
  waits: ReadonlyMap<string, NodeWaitState>,
  nowMs: number,
): void {
  if (typeof input !== 'object' || input === null) {
    throw reject('not_an_object');
  }
  if (Object.keys(input).some((key) => key !== 'nodeId' && key !== 'dueAt' && key !== 'changedBy')) {
    throw reject('not_an_object');
  }
  const { nodeId, dueAt, changedBy } = input as { nodeId?: unknown; dueAt?: unknown; changedBy?: unknown };
  if (typeof nodeId !== 'string' || nodeId.length === 0) {
    throw reject('node_id_blank');
  }
  const dueAtMs = typeof dueAt === 'string' ? parseInstant(dueAt) : Number.NaN;
  if (Number.isNaN(dueAtMs)) {
    throw reject('due_at_invalid');
  }
  if ('changedBy' in input && (typeof changedBy !== 'string' || changedBy.length === 0)) {
    throw reject('changed_by_blank');
  }
  if (!knownNodes.has(nodeId)) {
    throw reject('unknown_node', nodeId);
  }
  const state = waits.get(nodeId);
  if (state === undefined) {
    throw reject('not_waiting', nodeId);
  }
  if (state.status === 'resolved') {
    throw reject('already_resolved', nodeId);
  }
  if (state.dueAtMs === undefined) {
    throw reject('missing', nodeId);
  }
  if (dueAtMs - nowMs > MAX_DURATION_MS) {
    throw reject('out_of_range');
  }
}
