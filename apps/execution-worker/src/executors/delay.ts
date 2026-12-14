import {
  type ExecutionContext,
  type NodeExecutionResult,
  PermanentNodeExecutionError,
  parseDuration,
  resolveTemplate,
} from '@workflow-builder/execution-core';

import type { DelayNode } from '../domain/ai-studio-nodes';

// Completes on no port, so every line out of the step goes on. Nobody acts on it, so a fatal failure drops it.
export function executeDelay(node: DelayNode, context: ExecutionContext): NodeExecutionResult {
  const written: unknown = node.config.after;
  if (typeof written !== 'string' || written === '') throw invalidPeriod(node.id, 'it has none');

  const after = resolveTemplate(written, context);
  const afterMs = parseDuration(after);
  if (afterMs === undefined) {
    throw invalidPeriod(node.id, `'${after}' is not a duration such as '2d' or '90m'`);
  }
  return { waiting: true, yieldsToFailure: true, deadline: { afterMs, onExpiry: { output: { resolvedBy: 'timer' } } } };
}

function invalidPeriod(nodeId: string, detail: string) {
  return new PermanentNodeExecutionError('deadline_invalid', `Node '${nodeId}' has an invalid period: ${detail}`);
}
