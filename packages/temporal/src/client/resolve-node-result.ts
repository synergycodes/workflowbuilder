import {
  ApplicationFailure,
  WorkflowNotFoundError,
  WorkflowUpdateFailedError,
  WorkflowUpdateRPCTimeoutOrCancelledError,
} from '@temporalio/client';

import {
  CHANGE_NODE_DEADLINE_REJECTIONS,
  type ChangeNodeDeadlineResult,
  RESOLVE_NODE_REJECTIONS,
  type ResolveNodeRejection,
  type ResolveNodeResult,
} from '../core-contract';
import type { VerdictRejection } from '../workflow/core-contract';

type DeliveryRejection = Exclude<ResolveNodeRejection, VerdictRejection>;

// Turns the errors an update delivery can end in into the port's result. Anything the
// port has no code for is rethrown: a bug to surface, not a code to invent.
function mapDeliveryError<TCode extends string>(
  error: unknown,
  codes: readonly TCode[],
): { error: { code: TCode | DeliveryRejection; message: string } } {
  if (error instanceof WorkflowUpdateFailedError && error.cause instanceof ApplicationFailure) {
    const { type, message } = error.cause;
    if (typeof type === 'string' && (codes as readonly string[]).includes(type)) {
      return { error: { code: type as TCode, message } };
    }
  }
  if (error instanceof WorkflowNotFoundError) {
    return { error: { code: 'run_not_found', message: error.message } };
  }
  if (error instanceof WorkflowUpdateRPCTimeoutOrCancelledError) {
    return { error: { code: 'delivery_timeout', message: error.message } };
  }
  throw error;
}

export function mapResolveNodeError(error: unknown): ResolveNodeResult {
  return mapDeliveryError(error, RESOLVE_NODE_REJECTIONS);
}

export function mapChangeNodeDeadlineError(error: unknown): ChangeNodeDeadlineResult {
  return mapDeliveryError(error, CHANGE_NODE_DEADLINE_REJECTIONS);
}
