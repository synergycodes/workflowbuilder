import { describe, expect, it } from 'vitest';

// The real receiver, not a copy: the backend owns the publish contract. Resolved through the
// backend's own node_modules, so AI Studio takes no dependency on it. Where this test should
// live is still open (follow-up: decision-request-contract-test-home).
import { deadlineIssues, decisionRequestSchema } from '../../../../backend/src/domain/decision/decision-request-schema';
import { refundReviewRequest, seniorReviewRequest } from '../../data/refund-review-flow';
import { withDeadlineAfter } from '../../utils/human-decision/deadline';
import { reviewDecisionRequest } from '../review/default-properties-data';
import { defaultDecisionRequest } from './default-properties-data';

describe('the decision requests AI Studio ships, against the backend contract', () => {
  it.each([
    ['the Human decision preset', defaultDecisionRequest],
    ['the "Refund Review" template', refundReviewRequest],
    ['the "Refund Review" senior review', seniorReviewRequest],
    ['the Review preset', reviewDecisionRequest],
  ])('%s parses with decisionRequestSchema', (_name, request) => {
    const parsed = decisionRequestSchema.safeParse(request);

    expect(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues)).toBe(true);
  });

  it.each([
    ['the Human decision preset', defaultDecisionRequest],
    ['the Review preset', reviewDecisionRequest],
  ])('%s with a deadline written by "Expires after" passes the publish rules', (_name, request) => {
    const parsed = decisionRequestSchema.safeParse(withDeadlineAfter(request, '3d'));

    expect(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues)).toBe(true);
    expect(parsed.success ? deadlineIssues(parsed.data, []) : undefined).toEqual([]);
  });
});
