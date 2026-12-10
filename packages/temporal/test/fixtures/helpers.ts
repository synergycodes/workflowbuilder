import { WorkflowUpdateFailedError } from '@temporalio/client';
import { type History, historyToJSON } from '@temporalio/common/lib/proto-utils';
import { expect } from 'vitest';

export async function waitUntil(check: () => boolean, what: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// A rejected update writes nothing to history, so this lists exactly the updates that
// got past the validator.
export function acceptedUpdateIds(history: History): string[] {
  return (history.events ?? []).flatMap((event) => {
    const id = event.workflowExecutionUpdateAcceptedEventAttributes?.protocolInstanceId;
    return typeof id === 'string' ? [id] : [];
  });
}

export function countScheduledActivities(history: History): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const event of history.events ?? []) {
    const name = event.activityTaskScheduledEventAttributes?.activityType?.name;
    if (name) {
      counts[name] = (counts[name] ?? 0) + 1;
    }
  }

  return counts;
}

export async function expectRejected(update: Promise<unknown>, code: string): Promise<void> {
  const outcome: unknown = await update.then(
    () => 'unexpectedly accepted',
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(WorkflowUpdateFailedError);
  expect((outcome as WorkflowUpdateFailedError).cause).toMatchObject({ type: code });
}

// The patch ids of a history's markers, in the order the workflow recorded them.
export function patchIds(history: History | string): string[] {
  const json = JSON.parse(typeof history === 'string' ? history : historyToJSON(history)) as {
    events: { markerRecordedEventAttributes?: { details: { 'patch-data': { payloads: { data: string }[] } } } }[];
  };
  return json.events.flatMap(({ markerRecordedEventAttributes: marker }) => {
    if (!marker) return [];
    const data = marker.details['patch-data'].payloads[0].data;
    return [(JSON.parse(Buffer.from(data, 'base64').toString()) as { id: string }).id];
  });
}
