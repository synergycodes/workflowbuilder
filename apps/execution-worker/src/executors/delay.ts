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
    // The template, not what it resolved to: run-log redaction matches keys, never text inside a message.
    throw invalidPeriod(node.id, `'${written}' gives no duration such as '2d' or '90m'`);
  }
  return { waiting: true, yieldsToFailure: true, deadline: { afterMs, onExpiry: { output: { resolvedBy: 'timer' } } } };
}

function invalidPeriod(nodeId: string, detail: string) {
  return new PermanentNodeExecutionError('deadline_invalid', `Node '${nodeId}' has an invalid period: ${detail}`);
}
