import { describe, expect, it } from 'vitest';

import type { DecisionRequest } from '@workflow-builder/types/workflow-execution/decision-request';

import { proposalSourceResolver, resolveProposalSource } from './proposal-source';

function request(proposalSourceNodeId?: string): DecisionRequest {
  return {
    version: 1,
    actions: [{ name: 'approve', label: 'Approve', effect: 'resume', port: 'approved', reasonRequired: false }],
    schema: { type: 'object', properties: {} },
    ...(proposalSourceNodeId === undefined ? {} : { proposalSourceNodeId }),
  };
}

function edge(sourceNodeId: string, targetNodeId: string) {
  return { sourceNodeId, targetNodeId };
}

function delay(id: string) {
  return { id, type: 'test/wait', delay: { after: '2d' } };
}

describe('resolveProposalSource', () => {
  it('reports a node without a request, or an unknown id, as a node without a decision request', () => {
    const nodes = [{ id: 'plain', type: 'product/any' }];

    expect(resolveProposalSource(nodes, [], 'plain')).toEqual({ error: 'node_without_decision_request' });
    expect(resolveProposalSource(nodes, [], 'missing')).toEqual({ error: 'node_without_decision_request' });
  });

  it('returns an explicit source that is a direct predecessor', () => {
    const nodes = [
      { id: 'a', type: 'product/any' },
      { id: 'b', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request('a') },
    ];
    const edges = [edge('a', 'review'), edge('b', 'review')];

    expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ sourceNodeId: 'a' });
  });

  it('rejects an explicit source that is not a direct predecessor, including a successor', () => {
    const nodes = [
      { id: 'a', type: 'product/any' },
      { id: 'after', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request('after') },
    ];
    const edges = [edge('a', 'review'), edge('review', 'after')];

    expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ error: 'explicit_source_not_a_predecessor' });
  });

  it('falls back to the only direct predecessor when no source is declared', () => {
    const nodes = [
      { id: 'a', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request() },
    ];

    expect(resolveProposalSource(nodes, [edge('a', 'review')], 'review')).toEqual({ sourceNodeId: 'a' });
  });

  it('counts parallel edges from one node as a single predecessor', () => {
    const nodes = [
      { id: 'a', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request() },
    ];
    const edges = [edge('a', 'review'), edge('a', 'review')];

    expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ sourceNodeId: 'a' });
  });

  it('does not count a self-loop as a predecessor, explicit or implicit', () => {
    const explicitSelf = [
      { id: 'a', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request('review') },
    ];
    const implicitSelf = [{ id: 'review', type: 'product/any', decisionRequest: request() }];

    expect(resolveProposalSource(explicitSelf, [edge('a', 'review'), edge('review', 'review')], 'review')).toEqual({
      error: 'explicit_source_not_a_predecessor',
    });
    expect(resolveProposalSource(implicitSelf, [edge('review', 'review')], 'review')).toEqual({
      error: 'no_predecessor',
    });
  });

  it('reports no predecessor when the node has only outgoing edges', () => {
    const nodes = [
      { id: 'review', type: 'product/any', decisionRequest: request() },
      { id: 'after', type: 'product/any' },
    ];

    expect(resolveProposalSource(nodes, [edge('review', 'after')], 'review')).toEqual({ error: 'no_predecessor' });
  });

  it('reports ambiguity when several predecessors exist and none is declared', () => {
    const nodes = [
      { id: 'a', type: 'product/any' },
      { id: 'b', type: 'product/any' },
      { id: 'review', type: 'product/any', decisionRequest: request() },
    ];
    const edges = [edge('a', 'review'), edge('b', 'review')];

    expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ error: 'ambiguous_predecessor' });
  });

  describe('through a Delay', () => {
    it('takes the step before a Delay, and before several in a row', () => {
      const nodes = [
        { id: 'api', type: 'product/any' },
        delay('wait'),
        delay('wait-more'),
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];

      expect(resolveProposalSource(nodes, [edge('api', 'wait'), edge('wait', 'review')], 'review')).toEqual({
        sourceNodeId: 'api',
      });
      expect(
        resolveProposalSource(
          nodes,
          [edge('api', 'wait'), edge('wait', 'wait-more'), edge('wait-more', 'review')],
          'review',
        ),
      ).toEqual({ sourceNodeId: 'api' });
    });

    it('passes through a Delay declared as the source, which must still be a direct predecessor', () => {
      const throughDelay = [
        { id: 'api', type: 'product/any' },
        delay('wait'),
        { id: 'review', type: 'product/any', decisionRequest: request('wait') },
      ];
      const pastDelay = [
        { id: 'api', type: 'product/any' },
        delay('wait'),
        { id: 'review', type: 'product/any', decisionRequest: request('api') },
      ];
      const edges = [edge('api', 'wait'), edge('wait', 'review')];

      expect(resolveProposalSource(throughDelay, edges, 'review')).toEqual({ sourceNodeId: 'api' });
      expect(resolveProposalSource(pastDelay, edges, 'review')).toEqual({ error: 'explicit_source_not_a_predecessor' });
    });

    it('reports a Delay that nothing reaches as no predecessor, a cycle of Delays and a loop back included', () => {
      const nodes = [
        delay('wait'),
        delay('wait-more'),
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];

      expect(resolveProposalSource(nodes, [edge('wait', 'review')], 'review')).toEqual({ error: 'no_predecessor' });
      expect(
        resolveProposalSource(
          nodes,
          [edge('wait', 'wait-more'), edge('wait-more', 'wait'), edge('wait-more', 'review')],
          'review',
        ),
      ).toEqual({ error: 'no_predecessor' });
      expect(resolveProposalSource(nodes, [edge('review', 'wait'), edge('wait', 'review')], 'review')).toEqual({
        error: 'no_predecessor',
      });
    });

    it('reports a Delay after a join as ambiguous', () => {
      const nodes = [
        { id: 'a', type: 'product/any' },
        { id: 'b', type: 'product/any' },
        delay('wait'),
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];
      const edges = [edge('a', 'wait'), edge('b', 'wait'), edge('wait', 'review')];

      expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ error: 'ambiguous_predecessor' });
    });

    it('naming the Delay alone in front leaves its two steps behind it ambiguous', () => {
      const nodes = [
        { id: 'a', type: 'product/any' },
        { id: 'b', type: 'product/any' },
        delay('wait'),
        { id: 'review', type: 'product/any', decisionRequest: request('wait') },
      ];
      const edges = [edge('a', 'wait'), edge('b', 'wait'), edge('wait', 'review')];

      expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ error: 'ambiguous_predecessor' });
    });

    it('Review that sends the case back into its Delay judges the step before the Delay', () => {
      const nodes = [
        { id: 'start', type: 'product/any' },
        delay('wait'),
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];
      const edges = [edge('start', 'wait'), edge('wait', 'review'), edge('review', 'wait')];

      expect(resolveProposalSource(nodes, edges, 'review')).toEqual({ sourceNodeId: 'start' });
    });

    // One resolver checks every decision step of a flow and remembers what lies behind a run of Delays.
    it.each([
      ['review-1', 'review-2'],
      ['review-2', 'review-1'],
    ])('answers each decision step behind shared Delays as alone, %s checked first', (first, second) => {
      const nodes = [
        delay('wait-1'),
        delay('wait-2'),
        { id: 'review-1', type: 'product/any', decisionRequest: request() },
        { id: 'review-2', type: 'product/any', decisionRequest: request() },
      ];
      // review-2 is all that leads into the Delays, so it judges nothing and review-1 judges review-2.
      const edges = [
        edge('review-2', 'wait-1'),
        edge('wait-1', 'wait-2'),
        edge('wait-2', 'review-1'),
        edge('wait-2', 'review-2'),
      ];
      const expected: Record<string, unknown> = {
        'review-1': { sourceNodeId: 'review-2' },
        'review-2': { error: 'no_predecessor' },
      };
      const resolve = proposalSourceResolver(nodes, edges);

      expect(resolve(first!)).toEqual(expected[first!]);
      expect(resolve(second!)).toEqual(expected[second!]);
    });

    it('takes the first node of a repeated id, as the rest of the backend does', () => {
      const nodes = [
        { id: 'a', type: 'product/any' },
        delay('wait'),
        { id: 'wait', type: 'product/any' },
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];

      expect(resolveProposalSource(nodes, [edge('a', 'wait'), edge('wait', 'review')], 'review')).toEqual({
        sourceNodeId: 'a',
      });
    });

    it('looks through no node without `delay`, whatever its type is named', () => {
      const nodes = [
        { id: 'api', type: 'product/any' },
        { id: 'delay', type: 'test/delay' },
        { id: 'review', type: 'product/any', decisionRequest: request() },
      ];

      expect(resolveProposalSource(nodes, [edge('api', 'delay'), edge('delay', 'review')], 'review')).toEqual({
        sourceNodeId: 'delay',
      });
    });
  });
});
