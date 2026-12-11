import { describe, expect, it } from 'vitest';

import { EXPIRED_PORT, deadlineAfterOf, deadlinePortOf, withDeadlineAfter } from './deadline';

const request = { version: 1, actions: [{ name: 'ok', port: 'source:inner:ok' }] };

describe('deadline', () => {
  it('sets a route deadline on the expiry port', () => {
    expect(withDeadlineAfter(request, '30s')).toEqual({
      ...request,
      deadline: { after: '30s', policy: 'route', port: EXPIRED_PORT },
    });
  });

  it('removes the deadline for a blank value and keeps the rest', () => {
    const cleared = withDeadlineAfter(withDeadlineAfter(request, '30s'), '  ');

    expect(cleared).toEqual(request);
  });

  it('keeps the policy and port of a deadline it edits', () => {
    const rejecting = { ...request, deadline: { after: '1d', policy: 'reject' } };

    expect(withDeadlineAfter(rejecting, '2d')['deadline']).toEqual({ after: '2d', policy: 'reject' });
  });

  it('reads back the after it wrote, and nothing from a request without a deadline', () => {
    expect(deadlineAfterOf(withDeadlineAfter(request, '5d'))).toBe('5d');
    expect(deadlineAfterOf(request)).toBe('');
    expect(deadlineAfterOf({})).toBe('');
  });

  it('has a deadline port only while a deadline routes on one', () => {
    expect(deadlinePortOf(request)).toBeUndefined();
    expect(deadlinePortOf({ ...request, deadline: { after: '1d', policy: 'reject' } })).toBeUndefined();
    expect(deadlinePortOf(withDeadlineAfter(request, '1d'))).toBe(EXPIRED_PORT);
  });
});
