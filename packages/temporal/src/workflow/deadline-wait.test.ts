import { describe, expect, it } from 'vitest';

import type { CompletedNodeExecution } from './core-contract';
import { abandonWait } from './deadline-wait';
import type { NodeWaitState } from './verdict-validation';

const VERDICT: CompletedNodeExecution = { output: 'approved', nextPort: 'resumed' };

describe('abandonWait', () => {
  it('drops a wait that still waits', () => {
    const waits = new Map<string, NodeWaitState>([['gate', { status: 'waiting' }]]);

    expect(abandonWait(waits, 'gate')).toBe(true);
    expect(waits.has('gate')).toBe(false);
  });

  it('keeps a wait that already took its verdict', () => {
    const waits = new Map<string, NodeWaitState>([['gate', { status: 'resolved', resolution: VERDICT }]]);

    expect(abandonWait(waits, 'gate')).toBe(false);
    expect(waits.get('gate')).toEqual({ status: 'resolved', resolution: VERDICT });
  });

  it('answers false for a node that does not wait', () => {
    expect(abandonWait(new Map(), 'gate')).toBe(false);
  });
});
