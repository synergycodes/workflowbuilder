// The completion arrives through POST /api/executions/:id/decision, never through this executor.
import {
  type CompletedNodeExecution,
  type ExecutionContext,
  type NodeExecutionResult,
  PermanentNodeExecutionError,
  parseDuration,
  resolveTemplate,
} from '@workflow-builder/execution-core';
import type {
  DeadlineExpiry,
  DecisionDeadline,
  DecisionRequest,
} from '@workflow-builder/types/workflow-execution/decision-request';

import type { HumanDecisionNode } from '../domain/ai-studio-nodes';

export function executeHumanDecision(
  node: Pick<HumanDecisionNode, 'id' | 'decisionRequest'>,
  context: ExecutionContext,
): NodeExecutionResult {
  const request = node.decisionRequest;
  if (request === undefined) {
    throw new PermanentNodeExecutionError(
      'decision_request_missing',
      `Node '${node.id}' carries no decision request, so nobody could ever decide it`,
    );
  }
  const { deadline } = request;
  if (deadline === undefined) return { waiting: true };

  const after = resolveTemplate(deadline.after, context);
  const afterMs = parseDuration(after);
  if (afterMs === undefined) {
    // The template, not what it resolved to: run-log redaction matches keys, never text inside a message.
    throw invalidDeadline(node.id, `'${deadline.after}' gives no duration such as '5d' or '90m'`);
  }
  return { waiting: true, deadline: { afterMs, onExpiry: expiryCompletion(node.id, request, deadline) } };
}

function expiryCompletion(
  nodeId: string,
  request: DecisionRequest,
  deadline: DecisionDeadline,
): CompletedNodeExecution {
  if (deadline.policy === 'route') {
    if (!deadline.port) throw invalidDeadline(nodeId, "policy 'route' has no port");
    return { output: { expired: true, resolvedBy: 'timer' } satisfies DeadlineExpiry, nextPort: deadline.port };
  }
  if (deadline.policy === 'reject') {
    const reject = request.actions.find((action) => action.effect === 'reject');
    if (reject === undefined) throw invalidDeadline(nodeId, "policy 'reject' has no reject action");
    return {
      output: { action: reject.name, effect: 'reject', edits: {}, resolvedBy: 'timer' },
      nextPort: reject.port,
      outcome: { value: 'rejected', resolvedBy: 'timer' },
    };
  }
  throw invalidDeadline(nodeId, `policy '${String(deadline.policy)}' is unknown`);
}

function invalidDeadline(nodeId: string, detail: string) {
  return new PermanentNodeExecutionError('deadline_invalid', `Node '${nodeId}' has an invalid deadline: ${detail}`);
}
