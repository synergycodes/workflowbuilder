import { describe, expect, it } from 'vitest';

import { executionEvent as event } from '../stores/execution-event.fixture';
import { attemptOf } from './use-node-decision';

describe('attemptOf', () => {
  it('is zero when the node never parked', () => {
    expect(attemptOf([event({ type: 'node_started', nodeId: 'human-1' })], 'human-1')).toBe(0);
  });

  it('counts node_waiting events of that node only', () => {
    const events = [
      event({ type: 'node_waiting', nodeId: 'human-1' }),
      event({ type: 'node_waiting', nodeId: 'human-2' }),
      event({ type: 'node_completed', nodeId: 'human-1', payload: { output: {} } }),
      event({ type: 'node_waiting', nodeId: 'human-1' }),
    ];
    expect(attemptOf(events, 'human-1')).toBe(2);
    expect(attemptOf(events, 'human-2')).toBe(1);
  });
});
