import { describe, expect, it } from 'vitest';

import type { CompletedNodeExecution } from './core-contract';
import { abandonWait, waitForVerdictOrDeadline } from './deadline-wait';
import type { NodeWaitState } from './verdict-validation';

const ON_EXPIRY: CompletedNodeExecution = { output: { expired: true }, nextPort: 'expired' };
const VERDICT: CompletedNodeExecution = { output: 'approved', nextPort: 'resumed' };
const DUE_AT_MS = 10_000;

type PendingCondition = { fn: () => boolean; timeoutMs: number; settle: (fired: boolean) => void };

// `condition` stays pending until the test settles it, as the timer or an Update would.
function makeClock(startMs: number) {
  const clock = { nowMs: startMs, calls: [] as PendingCondition[] };
  return {
    clock,
    port: {
      now: () => clock.nowMs,
      condition: (fn: () => boolean, timeoutMs: number) =>
        new Promise<boolean>((resolve) => clock.calls.push({ fn, timeoutMs, settle: resolve })),
    },
  };
}

function waiting(dueAtMs: number): Map<string, NodeWaitState> {
  return new Map<string, NodeWaitState>([['gate', { status: 'waiting', dueAtMs }]]);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('waitForVerdictOrDeadline', () => {
  it('expires when the due time is reached', async () => {
    const waits = waiting(DUE_AT_MS);
    const { clock, port } = makeClock(4000);
    const done = waitForVerdictOrDeadline('gate', waits, ON_EXPIRY, port);

    await flush();
    expect(clock.calls).toHaveLength(1);
    expect(clock.calls[0].timeoutMs).toBe(6000);
    clock.nowMs = DUE_AT_MS;
    clock.calls[0].settle(false);
    await done;

    expect(waits.get('gate')).toEqual({ status: 'resolved', resolution: ON_EXPIRY, byDeadline: true });
  });

  it('never overwrites a verdict accepted in the same activation', async () => {
    const waits = waiting(DUE_AT_MS);
    const { clock, port } = makeClock(4000);
    const done = waitForVerdictOrDeadline('gate', waits, ON_EXPIRY, port);

    await flush();
    waits.set('gate', { status: 'resolved', resolution: VERDICT });
    clock.nowMs = DUE_AT_MS + 1;
    clock.calls[0].settle(false);
    await done;

    expect(waits.get('gate')).toEqual({ status: 'resolved', resolution: VERDICT });
    expect(clock.calls).toHaveLength(1);
  });

  it('re-arms on a moved due time', async () => {
    const waits = waiting(DUE_AT_MS);
    const { clock, port } = makeClock(4000);
    const done = waitForVerdictOrDeadline('gate', waits, ON_EXPIRY, port);

    await flush();
    expect(clock.calls[0].fn()).toBe(false);
    waits.set('gate', { status: 'waiting', dueAtMs: 30_000 });
    expect(clock.calls[0].fn()).toBe(true);
    clock.nowMs = 5000;
    clock.calls[0].settle(true);
    await flush();

    expect(clock.calls).toHaveLength(2);
    expect(clock.calls[1].timeoutMs).toBe(25_000);
    expect(waits.get('gate')).toEqual({ status: 'waiting', dueAtMs: 30_000 });

    clock.nowMs = 30_000;
    clock.calls[1].settle(false);
    await done;
    expect(waits.get('gate')).toEqual({ status: 'resolved', resolution: ON_EXPIRY, byDeadline: true });
  });

  it('a due time already reached resolves without calling condition', async () => {
    const waits = waiting(DUE_AT_MS);
    const { clock, port } = makeClock(DUE_AT_MS);

    await waitForVerdictOrDeadline('gate', waits, ON_EXPIRY, port);

    expect(clock.calls).toHaveLength(0);
    expect(waits.get('gate')).toEqual({ status: 'resolved', resolution: ON_EXPIRY, byDeadline: true });
  });
});

describe('abandonWait', () => {
  it('drops a wait that still waits', () => {
    const waits = waiting(DUE_AT_MS);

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
