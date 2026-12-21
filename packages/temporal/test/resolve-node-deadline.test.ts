import type { Client } from '@temporalio/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TemporalWorkflowEngine } from '../src/client/index';
import { CHANGE_NODE_DEADLINE_UPDATE_NAME, RESOLVE_NODE_UPDATE_NAME } from '../src/constants';

const NOW = Date.parse('2026-09-10T12:00:00Z');

// Just enough of a Client for resolveNode: the deadline wrapper and the handle's update call.
function fakeClient() {
  const executeUpdate = vi.fn<(name: string, options: unknown) => Promise<unknown>>(async () => {});
  const withDeadline = vi.fn(async (_deadline: number, run: () => Promise<unknown>) => run());
  const client = { withDeadline, workflow: { getHandle: () => ({ executeUpdate }) } } as unknown as Client;
  return { client, executeUpdate, withDeadline };
}

describe('TemporalWorkflowEngine.resolveNode deadline', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('bounds the update RPC by 10 s when resolveTimeoutMs is not given', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { client, withDeadline, executeUpdate } = fakeClient();

    const result = await new TemporalWorkflowEngine({ client }).resolveNode({
      executionId: 'e-1',
      nodeId: 'n-1',
      resolution: { output: 1 },
    });

    expect(result).toEqual({});
    expect(withDeadline).toHaveBeenCalledWith(NOW + 10_000, expect.any(Function));
    expect(executeUpdate).toHaveBeenCalledWith(RESOLVE_NODE_UPDATE_NAME, {
      args: [{ nodeId: 'n-1', resolution: { output: 1 } }],
    });
  });

  it('bounds it by resolveTimeoutMs when given', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { client, withDeadline } = fakeClient();

    await new TemporalWorkflowEngine({ client, resolveTimeoutMs: 250 }).resolveNode({
      executionId: 'e-1',
      nodeId: 'n-1',
      resolution: { output: 1 },
    });

    expect(withDeadline).toHaveBeenCalledWith(NOW + 250, expect.any(Function));
  });
});

describe('TemporalWorkflowEngine.changeNodeDeadline deadline', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('bounds the update RPC like resolveNode and answers with what the workflow returned', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { client, withDeadline, executeUpdate } = fakeClient();
    executeUpdate.mockResolvedValueOnce({ dueAt: '2026-09-10T13:00:00.000Z' });

    const result = await new TemporalWorkflowEngine({ client, resolveTimeoutMs: 250 }).changeNodeDeadline({
      executionId: 'e-1',
      nodeId: 'n-1',
      dueAt: '2026-09-10T14:00:00+01:00',
    });

    expect(result).toEqual({ dueAt: '2026-09-10T13:00:00.000Z' });
    expect(withDeadline).toHaveBeenCalledWith(NOW + 250, expect.any(Function));
    expect(executeUpdate).toHaveBeenCalledWith(CHANGE_NODE_DEADLINE_UPDATE_NAME, {
      args: [{ nodeId: 'n-1', dueAt: '2026-09-10T14:00:00+01:00' }],
    });
  });
});
