import { describe, expect, it } from 'vitest';

import { type ExecutionContext, PermanentNodeExecutionError } from '@workflow-builder/execution-core';
import type { DecisionDeadline, DecisionRequest } from '@workflow-builder/types/workflow-execution/decision-request';

import type { HumanDecisionNode, ReviewNode } from '../domain/ai-studio-nodes';
import { executeHumanDecision } from './human-decision';

const request: DecisionRequest = {
  version: 1,
  actions: [
    { name: 'approve', label: 'Approve', effect: 'resume', port: 'source:inner:approved', reasonRequired: false },
    { name: 'reject', label: 'Reject', effect: 'reject', port: 'source:inner:rejected', reasonRequired: false },
  ],
  schema: { type: 'object', properties: {} },
};

function humanDecisionNode(decisionRequest?: DecisionRequest): HumanDecisionNode {
  return {
    id: 'human-1',
    type: 'ai-studio/human-decision',
    config: {},
    ...(decisionRequest === undefined ? {} : { decisionRequest }),
  };
}

function reviewNode(decisionRequest?: DecisionRequest): ReviewNode {
  return {
    id: 'review-1',
    type: 'ai-studio/review',
    config: {},
    ...(decisionRequest === undefined ? {} : { decisionRequest }),
  };
}

function context(triggerPayload: Record<string, unknown> = {}): ExecutionContext {
  return { workflowId: 'wf', executionId: 'exec', triggerPayload, nodeOutputs: {}, variables: {}, global: {} };
}

const routeDeadline: DecisionDeadline = { after: '5d', policy: 'route', port: 'source:inner:expired' };

describe('executeHumanDecision', () => {
  it('returns exactly { waiting: true } for a node that carries a request', () => {
    expect(executeHumanDecision(humanDecisionNode(request), context())).toStrictEqual({ waiting: true });
  });

  it('is not a second validator: a request with no actions still parks', () => {
    expect(executeHumanDecision(humanDecisionNode({ ...request, actions: [] }), context())).toStrictEqual({
      waiting: true,
    });
  });

  it('fails permanently with code "decision_request_missing" for a node without a request', () => {
    let thrown: unknown;
    try {
      executeHumanDecision(humanDecisionNode(), context());
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(PermanentNodeExecutionError);
    const error = thrown as PermanentNodeExecutionError;
    expect(error.code).toBe('decision_request_missing');
    expect(error.classification).toBe('permanent');
    expect(error.message).toContain("'human-1'");
  });

  describe('a Review node, bound to the same executor', () => {
    it('parks when it carries a request', () => {
      expect(executeHumanDecision(reviewNode(request), context())).toStrictEqual({ waiting: true });
    });

    it('fails permanently with code "decision_request_missing" without a request', () => {
      expect(() => executeHumanDecision(reviewNode(), context())).toThrow(
        expect.objectContaining({ code: 'decision_request_missing', classification: 'permanent' }),
      );
    });
  });
});

describe.each([
  ['Human decision', humanDecisionNode],
  ['Review', reviewNode],
] as const)('a deadline on a %s node', (_type, makeNode) => {
  const withDeadline = (deadline: DecisionDeadline) => makeNode({ ...request, deadline });
  const failureOf = (deadline: DecisionDeadline, runContext = context()) => {
    try {
      executeHumanDecision(withDeadline(deadline), runContext);
    } catch (error) {
      return error as PermanentNodeExecutionError;
    }
    throw new Error('expected a throw');
  };

  it('resolves a literal deadline', () => {
    expect(executeHumanDecision(withDeadline(routeDeadline), context())).toStrictEqual({
      waiting: true,
      deadline: {
        afterMs: 432_000_000,
        onExpiry: { output: { expired: true, resolvedBy: 'timer' }, nextPort: 'source:inner:expired' },
      },
    });
  });

  it('resolves a template deadline', () => {
    const result = executeHumanDecision(
      withDeadline({ ...routeDeadline, after: '{{trigger.settings.waitDays}}d' }),
      context({ settings: { waitDays: 2 } }),
    );

    expect(result).toMatchObject({ deadline: { afterMs: 172_800_000 } });
  });

  it('builds the reject completion from the reject action', () => {
    const result = executeHumanDecision(withDeadline({ after: '1h', policy: 'reject' }), context());

    expect(result).toMatchObject({
      deadline: {
        onExpiry: {
          output: { action: 'reject', effect: 'reject', edits: {}, resolvedBy: 'timer' },
          nextPort: 'source:inner:rejected',
          outcome: { value: 'rejected', resolvedBy: 'timer' },
        },
      },
    });
  });

  it('zero expires at once', () => {
    expect(executeHumanDecision(withDeadline({ ...routeDeadline, after: '0s' }), context())).toMatchObject({
      deadline: { afterMs: 0 },
    });
  });

  it.each(['-5d', '1e3s', '4000000d'])('refuses %s, which is not a duration', (after) => {
    const error = failureOf({ ...routeDeadline, after });

    expect(error.code).toBe('deadline_invalid');
    expect(error.message).toContain(after);
  });

  it('refuses a template that resolves to nothing', () => {
    const error = failureOf({ ...routeDeadline, after: '{{trigger.blank}}' }, context({ blank: '' }));

    expect(error.code).toBe('deadline_invalid');
  });

  it('names the template, not the value it resolved to, which the run log would show unredacted', () => {
    const error = failureOf({ ...routeDeadline, after: '{{trigger.secret}}' }, context({ secret: 'hunter2' }));

    expect(error.code).toBe('deadline_invalid');
    expect(error.message).toContain('{{trigger.secret}}');
    expect(error.message).not.toContain('hunter2');
  });

  it('refuses an unknown policy', () => {
    expect(failureOf({ ...routeDeadline, policy: 'skip' as 'route' }).code).toBe('deadline_invalid');
  });

  it('refuses a route policy without a port', () => {
    expect(failureOf({ after: '5d', policy: 'route' }).code).toBe('deadline_invalid');
    expect(failureOf({ ...routeDeadline, port: '' }).code).toBe('deadline_invalid');
  });

  it('refuses a reject policy when no action rejects', () => {
    const noReject = makeNode({
      ...request,
      actions: request.actions.filter((action) => action.effect !== 'reject'),
      deadline: { after: '5d', policy: 'reject' },
    });

    expect(() => executeHumanDecision(noReject, context())).toThrow(
      expect.objectContaining({ code: 'deadline_invalid' }),
    );
  });

  it('keeps the template error for an unresolvable template', () => {
    expect(failureOf({ ...routeDeadline, after: '{{trigger.missing}}d' }).code).toBe('template_unresolved');
  });
});
