import {
  ActivityFailure,
  ApplicationFailure,
  CancelledFailure,
  WorkflowNotFoundError,
  WorkflowUpdateFailedError,
  WorkflowUpdateRPCTimeoutOrCancelledError,
} from '@temporalio/client';
import { describe, expect, it } from 'vitest';

import { mapChangeNodeDeadlineError, mapResolveNodeError } from '../src/client/resolve-node-result';

function updateFailed(cause?: Error): WorkflowUpdateFailedError {
  return new WorkflowUpdateFailedError('Workflow Update failed', cause);
}

function rejection(type: string, message: string): ApplicationFailure {
  return ApplicationFailure.create({ type, message, nonRetryable: true });
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return 'did not throw';
}

describe('mapResolveNodeError', () => {
  it.each([
    'verdict_malformed',
    'verdict_for_unknown_node',
    'verdict_already_delivered',
    'verdict_after_deadline',
    'node_not_waiting',
  ])('answers the validator rejection %s as a result carrying its message', (code) => {
    const error = updateFailed(rejection(code, `because ${code}`));

    expect(mapResolveNodeError(error)).toEqual({ error: { code, message: `because ${code}` } });
  });

  it('answers a run the server no longer has as run_not_found', () => {
    const error = new WorkflowNotFoundError('workflow execution already completed', 'execution-1', undefined);

    expect(mapResolveNodeError(error)).toEqual({
      error: { code: 'run_not_found', message: 'workflow execution already completed' },
    });
  });

  it('answers an abandoned RPC as delivery_timeout', () => {
    const error = new WorkflowUpdateRPCTimeoutOrCancelledError('Deadline exceeded');

    expect(mapResolveNodeError(error)).toEqual({ error: { code: 'delivery_timeout', message: 'Deadline exceeded' } });
  });

  it('rethrows an update failure whose type the port does not declare', () => {
    const error = updateFailed(rejection('handler_exploded', 'unexpected'));

    expect(thrownBy(() => mapResolveNodeError(error))).toBe(error);
  });

  it('rethrows an update failure with no ApplicationFailure behind it', () => {
    const error = updateFailed(new Error('not a failure'));

    expect(thrownBy(() => mapResolveNodeError(error))).toBe(error);
  });

  it('rethrows an update failure without a cause', () => {
    const error = updateFailed();

    expect(thrownBy(() => mapResolveNodeError(error))).toBe(error);
  });

  it('rethrows anything that is not a delivery outcome', () => {
    const error = new Error('connection refused');

    expect(thrownBy(() => mapResolveNodeError(error))).toBe(error);
  });
});

describe('mapChangeNodeDeadlineError', () => {
  it.each([
    'deadline_change_malformed',
    'deadline_for_unknown_node',
    'node_not_waiting',
    'deadline_missing',
    'deadline_already_resolved',
    'deadline_out_of_range',
  ])('answers the validator rejection %s as a result carrying its message', (code) => {
    const error = updateFailed(rejection(code, `because ${code}`));

    expect(mapChangeNodeDeadlineError(error)).toEqual({ error: { code, message: `because ${code}` } });
  });

  it('answers run_not_found and delivery_timeout as resolveNode does', () => {
    expect(mapChangeNodeDeadlineError(new WorkflowNotFoundError('gone', 'execution-1', undefined))).toEqual({
      error: { code: 'run_not_found', message: 'gone' },
    });
    expect(mapChangeNodeDeadlineError(new WorkflowUpdateRPCTimeoutOrCancelledError('late'))).toEqual({
      error: { code: 'delivery_timeout', message: 'late' },
    });
  });

  it('answers an update the run closed on a cancel as run_not_found', () => {
    const error = updateFailed(new CancelledFailure('Workflow cancelled'));

    expect(mapChangeNodeDeadlineError(error)).toEqual({ error: { code: 'run_not_found', message: error.message } });
    expect(mapResolveNodeError(error)).toEqual({ error: { code: 'run_not_found', message: error.message } });
  });

  it('answers a failed node_deadline_changed write as delivery_timeout', () => {
    const error = updateFailed(
      new ActivityFailure('Activity task failed', 'emitEvent', 'activity-1', 'MAXIMUM_ATTEMPTS_REACHED', undefined),
    );

    expect(mapChangeNodeDeadlineError(error)).toEqual({ error: { code: 'delivery_timeout', message: error.message } });
  });

  it('answers a write cancelled while it ran as run_not_found', () => {
    const error = updateFailed(
      new ActivityFailure(
        'Activity task cancelled',
        'emitEvent',
        'activity-1',
        'CANCEL_REQUESTED',
        undefined,
        new CancelledFailure('Activity cancelled'),
      ),
    );

    expect(mapChangeNodeDeadlineError(error)).toEqual({ error: { code: 'run_not_found', message: error.message } });
  });

  it('rethrows a verdict code, which this update never answers with', () => {
    const error = updateFailed(rejection('verdict_already_delivered', 'not ours'));

    expect(thrownBy(() => mapChangeNodeDeadlineError(error))).toBe(error);
  });
});
