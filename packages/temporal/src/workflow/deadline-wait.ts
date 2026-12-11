import type { CompletedNodeExecution } from './core-contract';
import type { NodeWaitState } from './verdict-validation';

export type WaitClock = {
  now(): number;
  condition(fn: () => boolean, timeoutMs: number): Promise<boolean>;
};

// Keeps a wait that already took its verdict or its deadline, so it is never accepted and then dropped.
export function abandonWait(waits: Map<string, NodeWaitState>, nodeId: string): boolean {
  const state = waits.get(nodeId);
  return state?.status === 'waiting' && waits.delete(nodeId);
}

// Returns once the node no longer waits on a due time. The state after `condition` decides,
// never its return value: see durable-pause.decision-log.md, 03.11.2026.
export async function waitForVerdictOrDeadline(
  nodeId: string,
  waits: Map<string, NodeWaitState>,
  onExpiry: CompletedNodeExecution,
  clock: WaitClock,
): Promise<void> {
  for (;;) {
    const state = waits.get(nodeId);
    if (state?.status !== 'waiting' || state.dueAtMs === undefined) return;
    const { dueAtMs } = state;
    const remainingMs = dueAtMs - clock.now();
    if (remainingMs <= 0) {
      waits.set(nodeId, { status: 'resolved', resolution: onExpiry, byDeadline: true });
      return;
    }
    await clock.condition(() => {
      const current = waits.get(nodeId);
      return current?.status !== 'waiting' || current.dueAtMs !== dueAtMs;
    }, remainingMs);
  }
}
