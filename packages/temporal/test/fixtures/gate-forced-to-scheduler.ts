// Aliased for `@temporalio/workflow` in one replay bundle: the gate takes the event scheduler even on a run
// recorded without it, as a misrouted gate would. Every other patch keeps Temporal's answer.
import { patched as recordedPatch } from '@temporalio/workflow/lib/workflow';

export * from '@temporalio/workflow/lib/index';

export function patched(patchId: string): boolean {
  return patchId === 'wb-event-scheduler' || recordedPatch(patchId);
}
