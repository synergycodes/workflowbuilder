import type { NodeWaitState } from './verdict-validation';

// Keeps a wait that already took its verdict, so it is never accepted and then dropped.
export function abandonWait(waits: Map<string, NodeWaitState>, nodeId: string): boolean {
  const state = waits.get(nodeId);
  return state?.status === 'waiting' && waits.delete(nodeId);
}
