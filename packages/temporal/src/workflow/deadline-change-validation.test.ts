import { ApplicationFailure } from '@temporalio/workflow';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { type DeadlineChangeRejection, MAX_DURATION_MS } from './core-contract';
import { DEADLINE_CHANGE_REJECTION_MESSAGES, validateDeadlineChange } from './deadline-change-validation';
import type { NodeWaitState } from './verdict-validation';

const NOW_MS = Date.parse('2026-11-03T10:00:00.000Z');
const KNOWN_NODES = new Set(['start', 'gate', 'after']);
const GATE_WAITING = new Map<string, NodeWaitState>([['gate', { status: 'waiting', dueAtMs: NOW_MS + 60_000 }]]);
const IN_AN_HOUR = '2026-11-03T11:00:00.000Z';

function rejection(input?: unknown, waits: ReadonlyMap<string, NodeWaitState> = GATE_WAITING): string | undefined {
  try {
    validateDeadlineChange(input, KNOWN_NODES, waits, NOW_MS);
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(ApplicationFailure);
    return (error as ApplicationFailure).type ?? undefined;
  }
}

describe('validateDeadlineChange', () => {
  it('throws exactly the codes the port declares for the validator', () => {
    type Thrown = (typeof DEADLINE_CHANGE_REJECTION_MESSAGES)[keyof typeof DEADLINE_CHANGE_REJECTION_MESSAGES]['code'];

    expectTypeOf<Thrown>().toEqualTypeOf<DeadlineChangeRejection>();
  });

  it('accepts a later, an earlier, a past and the same due time', () => {
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR })).toBeUndefined();
    expect(rejection({ nodeId: 'gate', dueAt: '2026-11-03T10:00:30.000Z' })).toBeUndefined();
    expect(rejection({ nodeId: 'gate', dueAt: '2026-11-02T10:00:00.000Z' })).toBeUndefined();
    expect(rejection({ nodeId: 'gate', dueAt: '2026-11-03T10:01:00.000Z' })).toBeUndefined();
  });

  it('accepts the changedBy a caller names', () => {
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR, changedBy: 'user-42' })).toBeUndefined();
  });

  it('refuses a changedBy that is not a non-empty string with deadline_change_malformed', () => {
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR, changedBy: '' })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR, changedBy: 42 })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR, changedBy: null })).toBe('deadline_change_malformed');
  });

  it('accepts an offset other than Z and a leap day', () => {
    expect(rejection({ nodeId: 'gate', dueAt: '2026-11-03T12:00:00+01:00' })).toBeUndefined();
    expect(rejection({ nodeId: 'gate', dueAt: '2028-02-29T00:00:00Z' })).toBeUndefined();
  });

  it('refuses a malformed input with deadline_change_malformed', () => {
    expect(rejection()).toBe('deadline_change_malformed');
    expect(rejection(null)).toBe('deadline_change_malformed');
    expect(rejection('gate')).toBe('deadline_change_malformed');
    expect(rejection({ dueAt: IN_AN_HOUR })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: '', dueAt: IN_AN_HOUR })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 7, dueAt: IN_AN_HOUR })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'gate' })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'gate', dueAt: Date.parse(IN_AN_HOUR) })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR, attempt: 1 })).toBe('deadline_change_malformed');
  });

  it.each([
    ['not a date', 'tomorrow'],
    ['a date without a time', '2026-11-03'],
    ['a time without a zone', '2026-11-03T11:00:00'],
    ['an impossible time', '2026-11-03T25:00:00Z'],
    ['a day the month does not have', '2026-02-30T00:00:00Z'],
    ['hour 24', '2026-11-03T24:00:00Z'],
    ['a non-ISO date', 'Tue, 03 Nov 2026 11:00:00 GMT'],
  ])('refuses a dueAt that is %s with deadline_change_malformed', (_shape, dueAt) => {
    expect(rejection({ nodeId: 'gate', dueAt })).toBe('deadline_change_malformed');
  });

  it('refuses a node that is not in the definition with deadline_for_unknown_node', () => {
    expect(rejection({ nodeId: 'ghost', dueAt: IN_AN_HOUR })).toBe('deadline_for_unknown_node');
  });

  it('refuses a known node with no wait state with node_not_waiting', () => {
    expect(rejection({ nodeId: 'after', dueAt: IN_AN_HOUR })).toBe('node_not_waiting');
  });

  it('refuses a resolved node with deadline_already_resolved', () => {
    const waits = new Map<string, NodeWaitState>([['gate', { status: 'resolved', resolution: { output: 'done' } }]]);
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR }, waits)).toBe('deadline_already_resolved');
  });

  it('refuses a node that waits without a due time with deadline_missing', () => {
    const waits = new Map<string, NodeWaitState>([['gate', { status: 'waiting' }]]);
    expect(rejection({ nodeId: 'gate', dueAt: IN_AN_HOUR }, waits)).toBe('deadline_missing');
  });

  it('refuses a due time further ahead than Temporal allows with deadline_out_of_range', () => {
    expect(rejection({ nodeId: 'gate', dueAt: new Date(NOW_MS + MAX_DURATION_MS).toISOString() })).toBeUndefined();
    expect(rejection({ nodeId: 'gate', dueAt: new Date(NOW_MS + MAX_DURATION_MS + 1).toISOString() })).toBe(
      'deadline_out_of_range',
    );
  });

  it('checks in the declared order', () => {
    const resolved = new Map<string, NodeWaitState>([['gate', { status: 'resolved', resolution: { output: 1 } }]]);
    const farAway = new Date(NOW_MS + MAX_DURATION_MS + 1).toISOString();

    expect(rejection({ nodeId: 'ghost', dueAt: 'tomorrow' })).toBe('deadline_change_malformed');
    expect(rejection({ nodeId: 'ghost', dueAt: farAway })).toBe('deadline_for_unknown_node');
    expect(rejection({ nodeId: 'after', dueAt: farAway })).toBe('node_not_waiting');
    expect(rejection({ nodeId: 'gate', dueAt: farAway }, resolved)).toBe('deadline_already_resolved');
    expect(rejection({ nodeId: 'gate', dueAt: farAway }, new Map([['gate', { status: 'waiting' }]]))).toBe(
      'deadline_missing',
    );
  });
});
