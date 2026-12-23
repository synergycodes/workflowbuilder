import { describe, expect, it } from 'vitest';

import { parseDuration } from '@workflow-builder/execution-core';
import type { DecisionRequest } from '@workflow-builder/types/workflow-execution/decision-request';

// The schema publish admits, by relative path, as decision-request-contract.test.ts does.
import { admittedSnapshotSchema } from '../../../backend/src/domain/mapper/snapshot-schema';
import { delayNodeType } from '../nodes/delay';
import { humanDecisionNodeType } from '../nodes/human-decision';
import { defaultDecisionRequest } from '../nodes/human-decision/default-properties-data';
import { reviewNodeType } from '../nodes/review';
import { reviewDecisionRequest } from '../nodes/review/default-properties-data';
import { refundReviewOutputSchema } from '../utils/ai-agent/response-options';
import { editableFields } from '../utils/editor-form/editor-layout';
import { EXPIRED_PORT } from '../utils/human-decision/deadline';
import { aiStudioTemplates } from './ai-studio-templates';
import {
  FOLLOW_UP_DELAY,
  REVIEW_DEADLINE,
  SENIOR_DEADLINE,
  refundReviewFlow,
  refundReviewRequest,
  seniorReviewRequest,
} from './refund-review-flow';

const { nodes, edges } = refundReviewFlow.value.diagram;
const nodeById = (id: string) => nodes.find((node) => node.id === id)!;
const review = nodeById('review-1');
const senior = nodeById('senior-1');
const draft = nodeById('draft-1');
const brief = nodeById('escalate-1');

type Declared = Record<string, { title?: unknown; type?: unknown; readOnly?: unknown }>;
const draftProperties: Declared = refundReviewOutputSchema.properties;
const draftFields = Object.keys(draftProperties);
const reviewForm: Declared = refundReviewRequest.schema.properties;
const seniorForm: Declared = seniorReviewRequest.schema.properties;
const edgesInto = (nodeId: string) => edges.filter((edge) => edge.target === nodeId);
const edgesOutOf = (nodeId: string) => edges.filter((edge) => edge.source === nodeId);
const ports = (request: DecisionRequest) =>
  request.actions.flatMap((action) => ('port' in action ? [action.port] : []));
const portOf = (request: DecisionRequest, name: string) => {
  const action = request.actions.find((entry) => entry.name === name);
  return action && 'port' in action ? action.port : undefined;
};
const sourcesOf = (nodeId: string) => edgesInto(nodeId).map((edge) => [edge.source, edge.sourceHandle]);
const reachableFrom = (nodeId: string) => {
  const seen = new Set<string>();
  const next = [nodeId];
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    for (const edge of edgesOutOf(id)) {
      if (!seen.has(edge.target)) next.push(edge.target);
      seen.add(edge.target);
    }
  }
  return seen;
};

describe('refundReviewFlow', () => {
  it('is registered once among the AI Studio templates, under an id no other template uses', () => {
    const ids = aiStudioTemplates.map((template) => template.id);

    expect(aiStudioTemplates.filter((template) => template === refundReviewFlow)).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('renders both deciders with their own templates: the React Flow type is the palette type', () => {
    expect(review.type).toBe(reviewNodeType);
    expect(review.data.type).toBe(reviewNodeType);
    expect(review.data.properties['decisionRequest']).toBe(refundReviewRequest);
    expect(senior.type).toBe(humanDecisionNodeType);
    expect(senior.data.type).toBe(humanDecisionNodeType);
    expect(senior.data.properties['decisionRequest']).toBe(seniorReviewRequest);
  });

  it("offers the Review preset's actions and ports on the first review, adding only the refund form", () => {
    expect(refundReviewRequest.actions).toEqual(reviewDecisionRequest.actions);
    expect(refundReviewRequest.version).toBe(1);
    expect(refundReviewRequest.schema.properties.orderDate.readOnly).toBe(true);
    expect(refundReviewRequest.schema.required).toEqual(['refundAmount']);
    expect(refundReviewRequest).not.toHaveProperty('proposalSourceNodeId');
  });

  it("offers the Human decision preset's actions on the senior review, over the brief's fields", () => {
    expect(seniorReviewRequest.actions).toEqual(defaultDecisionRequest.actions);
    expect(seniorReviewRequest.version).toBe(1);
    expect(seniorReviewRequest.schema.required).toEqual(['refundAmount']);
    expect(seniorReviewRequest).not.toHaveProperty('proposalSourceNodeId');
  });

  it('gives each deciding node exactly one predecessor, as publishing requires', () => {
    expect(edgesInto('review-1').map((edge) => edge.source)).toEqual(['draft-1']);
    expect(edgesInto('senior-1').map((edge) => edge.source)).toEqual(['escalate-1']);
  });

  it('reaches the brief only through Escalated, and the brief re-proposes in the shared refund schema', () => {
    expect(edgesInto('escalate-1').map((edge) => [edge.source, edge.sourceHandle])).toEqual([
      ['review-1', portOf(refundReviewRequest, 'escalate')],
    ]);
    expect(brief.data.type).toBe('ai-studio/ai-agent');
    expect(brief.data.properties['outputSchema']).toBe(refundReviewOutputSchema);
  });

  it('draws one edge per action port of each decider, and from the Expired port, and none from a port it does not offer', () => {
    const reviewHandles = edgesOutOf('review-1').map((edge) => edge.sourceHandle);
    const seniorHandles = edgesOutOf('senior-1').map((edge) => edge.sourceHandle);

    expect([...reviewHandles].sort()).toEqual([...ports(refundReviewRequest), EXPIRED_PORT].sort());
    expect([...seniorHandles].sort()).toEqual([...ports(seniorReviewRequest)].sort());
  });

  it('joins both approvals into the confirmation and gives each rejection its own record', () => {
    const approvals = edgesInto('send-1').map((edge) => [edge.source, edge.sourceHandle]);

    expect([...approvals].sort()).toEqual([
      ['review-1', portOf(refundReviewRequest, 'approve')],
      ['senior-1', portOf(seniorReviewRequest, 'approve')],
    ]);
    expect(edgesInto('rejected-1').map((edge) => [edge.source, edge.sourceHandle])).toEqual([
      ['review-1', portOf(refundReviewRequest, 'reject')],
    ]);
    expect(edgesInto('rejected-2').map((edge) => [edge.source, edge.sourceHandle])).toEqual([
      ['senior-1', portOf(seniorReviewRequest, 'reject')],
    ]);
  });

  it('keeps both deadlines and the Delay to minutes, so a demo run shows them firing', () => {
    for (const period of [REVIEW_DEADLINE, SENIOR_DEADLINE, FOLLOW_UP_DELAY]) {
      expect(parseDuration(period), period).toBeGreaterThan(0);
      expect(parseDuration(period), period).toBeLessThanOrEqual(10 * 60_000);
    }
  });

  it('routes an expired first review to its own holding reply, away from the brief and the confirmation', () => {
    expect(refundReviewRequest.deadline).toEqual({ after: REVIEW_DEADLINE, policy: 'route', port: EXPIRED_PORT });
    expect(sourcesOf('expired-1')).toEqual([['review-1', EXPIRED_PORT]]);
    expect(sourcesOf('expired-view-1')).toEqual([['expired-1', 'source']]);
    for (const nodeId of ['escalate-1', 'senior-1', 'send-1']) {
      expect(reachableFrom('expired-1').has(nodeId), nodeId).toBe(false);
    }
  });

  it("rejects an undecided senior review on the timer, through the senior's Rejected handle", () => {
    expect(seniorReviewRequest.deadline).toEqual({ after: SENIOR_DEADLINE, policy: 'reject' });
    expect(sourcesOf('rejected-2')).toEqual([['senior-1', portOf(seniorReviewRequest, 'reject')]]);
  });

  it('waits after the confirmation, then checks in with the customer, beside the confirmation it shows', () => {
    const delay = nodeById('delay-1');

    expect(delay.data.type).toBe(delayNodeType);
    expect(delay.data.properties['delay']).toEqual({ after: FOLLOW_UP_DELAY });
    expect(sourcesOf('delay-1')).toEqual([['send-1', 'source']]);
    expect(sourcesOf('follow-up-1')).toEqual([['delay-1', 'source']]);
    expect(sourcesOf('follow-up-view-1')).toEqual([['follow-up-1', 'source']]);
    expect(sourcesOf('done-1')).toEqual([['send-1', 'source']]);
  });

  // A step that no decision leads to starts as soon as its own input is done, so it finishes while the review waits.
  it('summarizes the case on a branch beside the first review, which no decision leads into', () => {
    expect(sourcesOf('summary-1')).toEqual([['draft-1', 'source']]);
    expect(sourcesOf('summary-view-1')).toEqual([['summary-1', 'source']]);
    for (const decider of ['review-1', 'senior-1']) {
      expect(reachableFrom(decider).has('summary-1'), decider).toBe(false);
    }
  });

  it('publishes as a whole: the backend snapshot schema accepts it, graph rules included', () => {
    const parsed = admittedSnapshotSchema.safeParse(structuredClone({ nodes, edges }));

    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  });

  it('connects every edge to nodes that exist', () => {
    const ids = new Set(nodes.map((node) => node.id));

    for (const edge of edges) {
      expect(ids.has(edge.source), edge.id).toBe(true);
      expect(ids.has(edge.target), edge.id).toBe(true);
    }
  });
});

describe('the draft the first reviewer sees', () => {
  it('seeds the shared refund review schema, the one the Response format dropdown offers', () => {
    expect(draft.data.properties['outputSchema']).toBe(refundReviewOutputSchema);
  });

  it('lists the four draft fields, each with a title', () => {
    expect(draftFields).toEqual(['refundAmount', 'orderDate', 'replyDraft', 'internalReasoning']);
    for (const field of draftFields) {
      expect(typeof draftProperties[field]?.title, field).toBe('string');
    }
  });

  it("meets the provider's strict mode at the top level: every field required, no extra keys", () => {
    expect([...refundReviewOutputSchema.required].sort()).toEqual([...draftFields].sort());
    expect(refundReviewOutputSchema.additionalProperties).toBe(false);
  });

  // The confirmation sends the reply the person approves, so it has to stay a field they can correct.
  it('lets the person correct the amount and the reply, not the order date', () => {
    expect([...editableFields(refundReviewRequest.schema)]).toEqual(['refundAmount', 'replyDraft']);
  });

  it('puts every draft field except internalReasoning on the decision form, under the same titles and types', () => {
    expect(Object.keys(reviewForm)).toEqual(['refundAmount', 'orderDate', 'replyDraft']);
    for (const [field, declared] of Object.entries(reviewForm)) {
      expect(declared.title, field).toBe(draftProperties[field]?.title);
      expect(declared.type, field).toBe(draftProperties[field]?.type);
    }
  });
});

describe('the brief the senior reviewer sees', () => {
  it('puts every brief field on the decision form, under the same titles and types', () => {
    expect(Object.keys(seniorForm)).toEqual(draftFields);
    for (const [field, declared] of Object.entries(seniorForm)) {
      expect(declared.title, field).toBe(draftProperties[field]?.title);
      expect(declared.type, field).toBe(draftProperties[field]?.type);
    }
  });

  // The note explains the escalation; the senior reads it and corrects the numbers, not the note.
  it('lets the senior correct the amount and the reply, and read the order date and the reasoning', () => {
    expect([...editableFields(seniorReviewRequest.schema)]).toEqual(['refundAmount', 'replyDraft']);
    expect(seniorForm['orderDate']?.readOnly).toBe(true);
    expect(seniorForm['internalReasoning']?.readOnly).toBe(true);
  });
});
