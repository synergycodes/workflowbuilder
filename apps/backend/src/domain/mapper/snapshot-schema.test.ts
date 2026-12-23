import { describe, expect, it } from 'vitest';

import { type DecisionIssueCode, decisionIssueMessage, decisionIssueOf } from '../decision/decision-issues';
import { mapToExecutionModel } from './from-integration-data';
import { admittedSnapshotSchema, workflowSnapshotSchema } from './snapshot-schema';

describe('workflowSnapshotSchema', () => {
  it('accepts a structurally valid snapshot regardless of node type vocabulary', () => {
    const snapshot = {
      nodes: [
        { id: 'n1', data: { type: 'my-product/source', properties: { x: 1 } } },
        { id: 'n2', data: { type: 'unknown/whatever', properties: {} } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    };

    expect(workflowSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it('keeps `data.isStartNode` so entrypoints stay identifiable', () => {
    const snapshot = {
      nodes: [{ id: 'n1', data: { type: 'my-product/trigger', isStartNode: true } }],
      edges: [],
    };

    const result = workflowSnapshotSchema.parse(snapshot);
    expect(result.nodes[0]!.data.isStartNode).toBe(true);
  });

  it("strips the editor's node kind — it is a rendering detail, not an entrypoint marker", () => {
    const snapshot = {
      nodes: [{ id: 'n1', type: 'start-node', data: { type: 'my-product/trigger' } }],
      edges: [],
    };

    const result = workflowSnapshotSchema.parse(snapshot);
    expect(result.nodes[0]).not.toHaveProperty('type');
  });

  it('rejects a node missing `id`', () => {
    const snapshot = {
      nodes: [{ data: { type: 'x/y' } }],
      edges: [],
    };

    const result = workflowSnapshotSchema.safeParse(snapshot);
    expect(result.success).toBe(false);
  });

  it('rejects a node missing `data.type`', () => {
    const snapshot = {
      nodes: [{ id: 'n1', data: { properties: {} } }],
      edges: [],
    };

    const result = workflowSnapshotSchema.safeParse(snapshot);
    expect(result.success).toBe(false);
  });

  it('rejects an edge missing `source` or `target`', () => {
    const missingTarget = workflowSnapshotSchema.safeParse({
      nodes: [],
      edges: [{ id: 'e1', source: 'n1' }],
    });
    const missingSource = workflowSnapshotSchema.safeParse({
      nodes: [],
      edges: [{ id: 'e1', target: 'n2' }],
    });

    expect(missingTarget.success).toBe(false);
    expect(missingSource.success).toBe(false);
  });

  it('accepts edges with optional or null `sourceHandle`', () => {
    const omitted = workflowSnapshotSchema.safeParse({
      nodes: [],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    });
    const explicitNull = workflowSnapshotSchema.safeParse({
      nodes: [],
      edges: [{ id: 'e2', source: 'a', target: 'b', sourceHandle: null }],
    });
    const explicitString = workflowSnapshotSchema.safeParse({
      nodes: [],
      edges: [{ id: 'e3', source: 'a', target: 'b', sourceHandle: 'branch-1' }],
    });

    expect(omitted.success).toBe(true);
    expect(explicitNull.success).toBe(true);
    expect(explicitString.success).toBe(true);
  });

  it('accepts arbitrarily nested properties (passed through opaquely)', () => {
    const snapshot = {
      nodes: [
        {
          id: 'n1',
          data: {
            type: 'product/decision',
            properties: {
              decisionBranches: [
                {
                  sourceHandle: 'b1',
                  conditions: [{ x: 'a', y: 'b', comparisonOperator: 'isEqual' }],
                },
              ],
              meta: { custom: { deeply: { nested: true } } },
            },
          },
        },
      ],
      edges: [],
    };

    expect(workflowSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });
});

function node(id: string, properties?: Record<string, unknown>) {
  return { id, data: { type: 'product/any', properties } };
}

function edge(source: string, target: string, sourceHandle?: string) {
  return { id: `${source}->${target}${sourceHandle ?? ''}`, source, target, sourceHandle };
}

function issuesOf(snapshot: unknown): { path: string; message: string }[] {
  const result = workflowSnapshotSchema.safeParse(snapshot);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

function issuePaths(snapshot: unknown): string[] {
  return issuesOf(snapshot).map((issue) => issue.path);
}

describe('workflowSnapshotSchema: decision requests', () => {
  const approve = { name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' };
  const askAgain = { name: 'ask-again', label: 'Ask again', effect: 'rerun-source' };
  const emptyForm = { type: 'object', properties: {} };

  function decisionNode(id: string, decisionRequest: Record<string, unknown>) {
    return {
      id,
      data: {
        type: 'product/any',
        properties: { decisionRequest: { version: 1, schema: emptyForm, ...decisionRequest } },
      },
    };
  }

  it('parses a decision request inside properties and materialises the rerun default', () => {
    const parsed = workflowSnapshotSchema.parse({
      nodes: [node('src'), decisionNode('review', { actions: [approve, askAgain] })],
      edges: [edge('src', 'review')],
    });

    expect(parsed.nodes[1]!.data.properties?.decisionRequest?.actions).toEqual([
      { ...approve, reasonRequired: false },
      { ...askAgain, maxIterations: 3 },
    ]);
  });

  it('accepts a request whose reject port has no edge: publish never requires a rejection path', () => {
    const reject = { name: 'reject', label: 'Reject', effect: 'reject', port: 'rejected' };
    const snapshot = {
      nodes: [
        node('src'),
        decisionNode('review', { actions: [{ ...approve, port: 'approved' }, reject] }),
        node('next'),
      ],
      edges: [edge('src', 'review'), edge('review', 'next', 'approved')],
    };

    expect(issuePaths(snapshot)).toEqual([]);
    const definition = mapToExecutionModel('wf-1', workflowSnapshotSchema.parse(snapshot));
    expect(definition.edges.filter((candidate) => candidate.sourceNodeId === 'review')).toEqual([
      expect.objectContaining({ targetNodeId: 'next', sourceHandle: 'approved' }),
    ]);
  });

  it('leaves the properties of a node without a request untouched', () => {
    const properties = { label: 'Plain', decisionBranches: [{ x: 1 }], meta: { deep: { nested: true } } };

    const parsed = workflowSnapshotSchema.parse({ nodes: [node('n1', properties)], edges: [] });

    expect(parsed.nodes[0]!.data.properties).toEqual(properties);
  });

  it('points a request issue at the node index and field', () => {
    const snapshot = {
      nodes: [node('src'), decisionNode('review', { actions: [approve, { ...approve, name: 'approve-2' }] })],
      edges: [edge('src', 'review')],
    };

    expect(issuePaths(snapshot)).toContain('nodes.1.data.properties.decisionRequest.actions.1.port');
  });

  it('rejects `decisionRequest: null`; absent is the only way to carry no request', () => {
    const snapshot = { nodes: [node('n1', { decisionRequest: null })], edges: [] };

    expect(issuePaths(snapshot)).toContain('nodes.0.data.properties.decisionRequest');
  });

  it.each<{ name: string; snapshot: unknown }>([
    {
      name: 'an explicit source that is a direct predecessor',
      snapshot: {
        nodes: [node('a'), node('b'), decisionNode('review', { actions: [approve], proposalSourceNodeId: 'a' })],
        edges: [edge('a', 'review'), edge('b', 'review')],
      },
    },
    {
      name: 'a rerun-source node with exactly one predecessor and no explicit source',
      snapshot: {
        nodes: [node('a'), decisionNode('review', { actions: [approve, askAgain] })],
        edges: [edge('a', 'review')],
      },
    },
    {
      name: 'a rerun-source node with several predecessors when the explicit source picks one',
      snapshot: {
        nodes: [
          node('a'),
          node('b'),
          decisionNode('review', { actions: [approve, askAgain], proposalSourceNodeId: 'b' }),
        ],
        edges: [edge('a', 'review'), edge('b', 'review')],
      },
    },
    {
      name: 'a rerun-source node whose single predecessor connects through two handles',
      snapshot: {
        nodes: [node('a'), decisionNode('review', { actions: [approve, askAgain] })],
        edges: [edge('a', 'review', 'left'), edge('a', 'review', 'right')],
      },
    },
    {
      name: 'a node without rerun-source whose explicit source carries its own decision request',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('first', { actions: [approve] }),
          decisionNode('second', { actions: [approve], proposalSourceNodeId: 'first' }),
        ],
        edges: [edge('a', 'first'), edge('first', 'second')],
      },
    },
    {
      name: 'two independent deciding nodes in one snapshot',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('review-1', { actions: [approve, askAgain] }),
          node('b'),
          decisionNode('review-2', { actions: [approve, askAgain] }),
        ],
        edges: [edge('a', 'review-1'), edge('review-1', 'b'), edge('b', 'review-2')],
      },
    },
  ])('accepts $name', ({ snapshot }) => {
    expect(workflowSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it.each<{ name: string; snapshot: unknown; path: string; issue: { code: DecisionIssueCode; value?: string } }>([
    {
      name: 'an explicit source with no edge into the deciding node',
      snapshot: {
        nodes: [node('a'), node('b'), decisionNode('review', { actions: [approve], proposalSourceNodeId: 'b' })],
        edges: [edge('a', 'review')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_not_a_predecessor', value: 'b' },
    },
    {
      name: 'an explicit source that is a successor, not a predecessor',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('review', { actions: [approve], proposalSourceNodeId: 'after' }),
          node('after'),
        ],
        edges: [edge('a', 'review'), edge('review', 'after')],
      },
      path: 'nodes.1.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_not_a_predecessor', value: 'after' },
    },
    {
      name: 'a rerun-source node with no predecessor',
      snapshot: {
        nodes: [decisionNode('review', { actions: [approve, askAgain] }), node('after')],
        edges: [edge('review', 'after')],
      },
      path: 'nodes.0.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_missing' },
    },
    {
      name: 'a rerun-source node with several predecessors and no explicit source',
      snapshot: {
        nodes: [node('a'), node('b'), decisionNode('review', { actions: [approve, askAgain] })],
        edges: [edge('a', 'review'), edge('b', 'review')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_ambiguous' },
    },
    {
      name: 'a rerun-source node whose implicit source carries its own decision request',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('first', { actions: [approve] }),
          decisionNode('second', { actions: [approve, askAgain] }),
        ],
        edges: [edge('a', 'first'), edge('first', 'second')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_has_decision_request', value: 'first' },
    },
    {
      name: 'a node with no predecessor, so its proposal source cannot be resolved',
      snapshot: { nodes: [decisionNode('review', { actions: [approve] })], edges: [] },
      path: 'nodes.0.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_missing' },
    },
    {
      name: 'a node with several predecessors and no explicit source',
      snapshot: {
        nodes: [node('a'), node('b'), decisionNode('review', { actions: [approve] })],
        edges: [edge('a', 'review'), edge('b', 'review')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_ambiguous' },
    },
    {
      name: 'a rerun-source node whose explicit source carries its own decision request',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('first', { actions: [approve] }),
          decisionNode('second', { actions: [approve, askAgain], proposalSourceNodeId: 'first' }),
        ],
        edges: [edge('a', 'first'), edge('a', 'second'), edge('first', 'second')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_has_decision_request', value: 'first' },
    },
    {
      name: 'only the broken node when another deciding node in the snapshot is fine',
      snapshot: {
        nodes: [
          node('a'),
          decisionNode('review-1', { actions: [approve, askAgain] }),
          decisionNode('review-2', { actions: [approve, askAgain] }),
        ],
        edges: [edge('a', 'review-1'), edge('a', 'review-2'), edge('review-1', 'review-2')],
      },
      path: 'nodes.2.data.properties.decisionRequest.proposalSourceNodeId',
      issue: { code: 'source_ambiguous' },
    },
  ])('rejects $name', ({ snapshot, path, issue }) => {
    const sourceIssues = issuesOf(snapshot).filter((candidate) => candidate.path.endsWith('proposalSourceNodeId'));

    expect(sourceIssues).toEqual([{ path, message: decisionIssueMessage(issue.code, issue.value) }]);
  });

  function throughJoin(proposalSourceNodeId?: string) {
    return {
      nodes: [
        node('a'),
        node('b'),
        delayNode('wait', '2d'),
        decisionNode('review', { actions: [approve], ...(proposalSourceNodeId ? { proposalSourceNodeId } : {}) }),
      ],
      edges: [edge('a', 'wait'), edge('b', 'wait'), edge('wait', 'review')],
    };
  }

  it('refuses a request after a Delay that follows a join, whatever source it names', () => {
    const path = 'nodes.3.data.properties.decisionRequest.proposalSourceNodeId';

    expect(issuesOf(throughJoin())).toEqual([{ path, message: decisionIssueMessage('source_ambiguous') }]);
    expect(issuesOf(throughJoin('wait'))).toEqual([
      { path, message: decisionIssueMessage('source_ambiguous', 'wait') },
    ]);
    expect(issuesOf(throughJoin('a'))).toEqual([
      { path, message: decisionIssueMessage('source_not_a_predecessor', 'a') },
    ]);
  });

  it('judges the step in front of a Delay: a rerun-source behind it may not re-run a step that decides itself', () => {
    const snapshot = {
      nodes: [
        node('a'),
        decisionNode('first', { actions: [approve] }),
        delayNode('wait', '2d'),
        decisionNode('second', { actions: [approve, askAgain] }),
      ],
      edges: [edge('a', 'first'), edge('first', 'wait'), edge('wait', 'second')],
    };

    expect(issuesOf(snapshot)).toEqual([
      {
        path: 'nodes.3.data.properties.decisionRequest.proposalSourceNodeId',
        message: decisionIssueMessage('source_has_decision_request', 'first'),
      },
    ]);
  });

  // Publish runs unauthenticated on the public demo, so a crafted flow under the 1 MB body limit must not stall it.
  it('checks a chain of 800 Delays with a decision step behind each within a second', () => {
    const waits = Array.from({ length: 800 }, (_, index) => `wait-${index}`);
    const snapshot = {
      nodes: [
        node('a'),
        ...waits.map((id) => delayNode(id, '1d')),
        ...waits.map((id) => decisionNode(`review-${id}`, { actions: [approve] })),
      ],
      edges: [
        edge('a', waits[0]!),
        ...waits.slice(1).map((id, index) => edge(waits[index]!, id)),
        ...waits.map((id) => edge(id, `review-${id}`)),
      ],
    };

    const begun = performance.now();
    const issues = issuesOf(snapshot);

    expect(issues).toEqual([]);
    expect(performance.now() - begun).toBeLessThan(1000);
  });

  // The decision and due-time routes re-check a stored run's flow on every request, with no rate limit.
  it.each([
    { name: 'a chain of Delays', delays: 3900, decisions: 1450, linesBack: false },
    { name: 'a chain of Delays linked both ways', delays: 2500, decisions: 1500, linesBack: true },
  ])(
    'checks the largest flow the 1 MiB body limit lets in, decision steps behind $name, within half a second',
    ({ delays, decisions, linesBack }) => {
      const waits = Array.from({ length: delays }, (_, index) => `wait-${index}`);
      const reviews = Array.from({ length: decisions }, (_, index) => `review-${index}`);
      const last = waits.at(-1)!;
      const snapshot = {
        nodes: [
          node('a'),
          ...waits.map((id) => delayNode(id, '1d')),
          ...reviews.map((id) => decisionNode(id, { actions: [approve] })),
        ],
        edges: [
          edge('a', waits[0]!),
          ...waits
            .slice(1)
            .flatMap((id, index) => [edge(waits[index]!, id), ...(linesBack ? [edge(id, waits[index]!)] : [])]),
          ...reviews.map((id) => edge(last, id)),
        ],
      };
      expect(JSON.stringify(snapshot).length).toBeLessThanOrEqual(1024 * 1024);

      const begun = performance.now();
      const issues = issuesOf(snapshot);

      expect(issues).toEqual([]);
      expect(performance.now() - begun).toBeLessThan(500);
    },
  );

  function withErrorPolicy(deciding: ReturnType<typeof decisionNode>, errorPolicy: string) {
    return { ...deciding, data: { ...deciding.data, properties: { ...deciding.data.properties, errorPolicy } } };
  }

  it("rejects errorPolicy 'continue' on a node that carries a decision request", () => {
    const snapshot = {
      nodes: [node('src'), withErrorPolicy(decisionNode('review', { actions: [approve] }), 'continue')],
      edges: [edge('src', 'review')],
    };
    const result = workflowSnapshotSchema.safeParse(snapshot);

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['nodes', 1, 'data', 'properties', 'errorPolicy'],
        message: decisionIssueMessage('error_policy_continue'),
        params: { issue: 'error_policy_continue' },
      }),
    ]);
  });

  it('reports the errorPolicy issue beside a source issue on the same node', () => {
    const snapshot = {
      nodes: [withErrorPolicy(decisionNode('review', { actions: [approve] }), 'continue')],
      edges: [],
    };

    expect(issuePaths(snapshot)).toEqual([
      'nodes.0.data.properties.errorPolicy',
      'nodes.0.data.properties.decisionRequest.proposalSourceNodeId',
    ]);
  });

  it.each(['fail', 'errorRoute'])("accepts errorPolicy '%s' on a node that carries a decision request", (policy) => {
    const snapshot = {
      nodes: [node('src'), withErrorPolicy(decisionNode('review', { actions: [approve] }), policy)],
      edges: [edge('src', 'review')],
    };

    expect(issuePaths(snapshot)).toEqual([]);
  });

  it("leaves errorPolicy 'continue' alone on a node without a request", () => {
    const snapshot = { nodes: [node('src', { errorPolicy: 'continue' })], edges: [] };

    expect(issuePaths(snapshot)).toEqual([]);
  });
});

function delayNode(id: string, after: string, properties: Record<string, unknown> = {}) {
  return { id, data: { type: 'test/wait', properties: { ...properties, delay: { after } } } };
}

function admittedIssuesOf(snapshot: unknown): { path: string; message: string }[] {
  const result = admittedSnapshotSchema.safeParse(snapshot);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

describe('admittedSnapshotSchema: Delay steps', () => {
  const decisionRequest = {
    version: 1,
    schema: { type: 'object', properties: {} },
    actions: [{ name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' }],
  };

  it.each(['2d', '1.5h', '{{trigger.waitDays}}d', "{{trigger.waitDays | default:'2'}}d"])(
    'accepts the period %s',
    (after) => {
      expect(admittedIssuesOf({ nodes: [delayNode('wait', after)], edges: [] })).toEqual([]);
    },
  );

  it.each([
    ['an empty period', ''],
    ['a word', 'soon'],
    ['a space before the unit', '2 d'],
    ['a reference outside every namespace', '{{waitDays}}d'],
    ['a negative period', '-1d'],
    ['a fixed zero', '0d'],
  ])('refuses %s at the period', (_name, after) => {
    expect(admittedIssuesOf({ nodes: [delayNode('wait', after)], edges: [] })).toEqual([
      { path: 'nodes.0.data.properties.delay.after', message: decisionIssueMessage('deadline_format') },
    ]);
  });

  it('refuses a decision request on a Delay', () => {
    const snapshot = {
      nodes: [node('src'), delayNode('wait', '2d', { decisionRequest })],
      edges: [edge('src', 'wait')],
    };

    expect(admittedIssuesOf(snapshot)).toEqual([
      {
        path: 'nodes.1.data.properties.decisionRequest',
        message: decisionIssueMessage('delay_with_decision_request'),
      },
    ]);
  });

  it.each([
    ['of another type with a period in its properties', { type: 'product/any', properties: { after: 'soon' } }],
    ['whose type is named for a Delay', { type: 'test/delay', properties: { after: 'soon' } }],
  ])('gives neither Delay rule to a node without `delay`, %s', (_name, data) => {
    const snapshot = {
      nodes: [node('src'), { id: 'other', data: { ...data, properties: { ...data.properties, decisionRequest } } }],
      edges: [edge('src', 'other')],
    };

    expect(admittedIssuesOf(snapshot)).toEqual([]);
  });

  // Looked through, a node with nothing in front of it would leave the decision step with no source.
  it.each([
    ['of another type with a period in its properties', { type: 'product/any', properties: { after: '2d' } }],
    ['whose type is named for a Delay', { type: 'test/delay', properties: { after: '2d' } }],
  ])('a decision step judges a node without `delay` itself, %s', (_name, data) => {
    const snapshot = {
      nodes: [
        { id: 'other', data },
        { id: 'review', data: { type: 'product/any', properties: { decisionRequest } } },
      ],
      edges: [edge('other', 'review')],
    };

    expect(admittedIssuesOf(snapshot)).toEqual([]);
    expect(admittedIssuesOf({ ...snapshot, nodes: [delayNode('other', '2d'), snapshot.nodes[1]] })).toEqual([
      {
        path: 'nodes.1.data.properties.decisionRequest.proposalSourceNodeId',
        message: decisionIssueMessage('source_missing'),
      },
    ]);
  });

  it('the shape a stored run is read with leaves a Delay alone', () => {
    expect(issuesOf({ nodes: [delayNode('wait', 'soon')], edges: [] })).toEqual([]);
  });

  it('the shape passes and keeps an unknown key inside `delay`', () => {
    const wait = { id: 'wait', data: { type: 'test/wait', properties: { delay: { after: '2d', note: 'kept' } } } };

    expect(admittedIssuesOf({ nodes: [wait], edges: [] })).toEqual([]);
    expect(workflowSnapshotSchema.parse({ nodes: [wait], edges: [] }).nodes[0]?.data.properties?.['delay']).toEqual({
      after: '2d',
      note: 'kept',
    });
  });

  it.each([
    ['`null`', null],
    ['an object without a period', {}],
    ['a period that is no string', { after: 2 }],
  ])('the shape refuses `delay` as %s, with no domain code', (_name, delay) => {
    const result = workflowSnapshotSchema.safeParse({
      nodes: [{ id: 'wait', data: { type: 'test/wait', properties: { delay } } }],
      edges: [],
    });

    expect(result.success).toBe(false);
    const issues = result.error?.issues ?? [];
    expect(issues.map((issue) => issue.path.join('.'))).toEqual([
      expect.stringMatching(/^nodes\.0\.data\.properties\.delay/),
    ]);
    expect(issues.map((issue) => decisionIssueOf(issue))).toEqual([undefined]);
  });
});

describe('mapToExecutionModel', () => {
  it('copies every property the runner does not lift into `config`', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        {
          id: 'n1',
          data: {
            type: 'product/foo',
            properties: { foo: 1, bar: 'two', extra: { ui: 'metadata' }, label: 'Lifted', errorPolicy: 'continue' },
          },
        },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes).toEqual([
      {
        id: 'n1',
        type: 'product/foo',
        config: { foo: 1, bar: 'two', extra: { ui: 'metadata' } },
        label: 'Lifted',
        errorPolicy: 'continue',
      },
    ]);
  });

  // `workflowSnapshotSchema` refuses an own `__proto__`, so this reaches the mapper only if
  // that guard is bypassed. The mapper is exported, so it can be.
  it('ignores properties that are only inherited, however they got there', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'product/foo', properties: { own: 1 } } }],
      edges: [],
    });
    Object.setPrototypeOf(snapshot.nodes[0]?.data.properties ?? {}, {
      decisionRequest: { version: 99, actions: [] },
      delay: { after: '1d' },
      label: 'Inherited',
      errorPolicy: 'continue',
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes).toEqual([{ id: 'n1', type: 'product/foo', config: { own: 1 } }]);
  });

  it('defaults `config` to `{}` when properties are absent', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'product/empty' } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]?.config).toEqual({});
  });

  it('renames edge fields and normalises null sourceHandle to undefined', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'a', target: 'c', sourceHandle: null },
        { id: 'e3', source: 'a', target: 'd', sourceHandle: 'branch-x' },
      ],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.edges).toEqual([
      { id: 'e1', sourceNodeId: 'a', targetNodeId: 'b', sourceHandle: undefined },
      { id: 'e2', sourceNodeId: 'a', targetNodeId: 'c', sourceHandle: undefined },
      { id: 'e3', sourceNodeId: 'a', targetNodeId: 'd', sourceHandle: 'branch-x' },
    ]);
  });

  it("lifts `data.isStartNode` to role 'start'", () => {
    const result = mapToExecutionModel('wf-1', {
      nodes: [
        // Any node type can be an entrypoint — the flag is what counts, not the
        // product type or the visual template it renders with.
        { id: 'n1', data: { type: 'my-product/action', isStartNode: true } },
        { id: 'n2', data: { type: 'my-product/action', isStartNode: false } },
        { id: 'n3', data: { type: 'my-product/action' } },
      ],
      edges: [],
    });

    // Only the flagged node carries a role; the runner reads it to pick the
    // entrypoint instead of inferring one from in-degree.
    expect(result.nodes[0]!.role).toBe('start');
    expect(result.nodes[1]).not.toHaveProperty('role');
    expect(result.nodes[2]).not.toHaveProperty('role');
  });

  it('gives a legacy start-node kind no role — the flag is the only marker', () => {
    // Diagrams saved before the flag existed marked their entrypoint with the
    // editor's node kind alone. Those no longer resolve, and the runner rejects
    // them with "Workflow has no start node" until the node is re-created.
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', type: 'start-node', data: { type: 'my-product/trigger' } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]).not.toHaveProperty('role');
  });

  it('keeps the entrypoint flag out of `config`', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'my-product/trigger', isStartNode: true, properties: { foo: 1 } } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]!.config).toEqual({ foo: 1 });
  });

  it('lifts the authored label out of `config`', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        {
          id: 'n1',
          data: { type: 'my-product/action', properties: { label: 'Fetch order', description: 'why', foo: 1 } },
        },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]!.label).toBe('Fetch order');
    expect(result.nodes[0]!.config).toEqual({ description: 'why', foo: 1 });
  });

  it('trims the label and drops a blank one', () => {
    // An empty Summary renders as nothing; no Summary falls back to the activity type.
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        { id: 'n1', data: { type: 'my-product/action', properties: { label: '  Approve  ' } } },
        { id: 'n2', data: { type: 'my-product/action', properties: { label: '   ' } } },
        { id: 'n3', data: { type: 'my-product/action', properties: { label: '' } } },
        { id: 'n4', data: { type: 'my-product/action', properties: {} } },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]!.label).toBe('Approve');
    expect(result.nodes[1]).not.toHaveProperty('label');
    expect(result.nodes[2]).not.toHaveProperty('label');
    expect(result.nodes[3]).not.toHaveProperty('label');
  });

  it('ignores a non-string label rather than forwarding it', () => {
    // `properties` is `Record<string, unknown>` at the boundary.
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'my-product/action', properties: { label: { nested: true } } } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]).not.toHaveProperty('label');
  });

  it('drops an errorPolicy the runner does not know instead of leaving it in `config`', () => {
    // Destructured out of `properties` before it is validated, so an unrecognised
    // value vanishes rather than reaching an executor as ordinary config.
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        { id: 'n1', data: { type: 'my-product/action', properties: { errorPolicy: 'retryForever', foo: 1 } } },
        { id: 'n2', data: { type: 'my-product/action', properties: { foo: 1 } } },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]).not.toHaveProperty('errorPolicy');
    expect(result.nodes[1]).not.toHaveProperty('errorPolicy');
    expect(result.nodes[0]!.config).toEqual({ foo: 1 });
  });

  it('keeps an AI agent output schema on the way to `config`, like any key it does not know', () => {
    const outputSchema = {
      type: 'object',
      properties: { refundAmount: { type: 'number' } },
      required: ['refundAmount'],
    };
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'product/agent', properties: { systemPrompt: 'Decide.', outputSchema } } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]!.config).toEqual({ systemPrompt: 'Decide.', outputSchema });
  });

  it('passes unknown node types through unchanged — backend does not know any vocabulary', () => {
    // The whole point of the structural mapper: a type the backend has never
    // heard of reaches the worker, where the registry-miss becomes a
    // node_failed event with the missing-executor message.
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [{ id: 'n1', data: { type: 'never-seen-before/v3', properties: { x: 1 } } }],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]?.type).toBe('never-seen-before/v3');
  });

  it('lifts a Delay period out of `config` onto `delay`', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        { id: 'wait', data: { type: 'test/wait', properties: { label: 'Wait', foo: 1, delay: { after: '2d' } } } },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes).toEqual([
      { id: 'wait', type: 'test/wait', config: { foo: 1 }, label: 'Wait', delay: { after: '2d' } },
    ]);
  });

  it('lifts a validated decision request out of `config` onto `decisionRequest`', () => {
    const request = {
      version: 1,
      actions: [
        { name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' },
        { name: 'ask-again', label: 'Ask again', effect: 'rerun-source' },
      ],
      schema: { type: 'object', properties: {} },
    };
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        { id: 'a', data: { type: 'product/any' } },
        {
          id: 'review',
          data: { type: 'product/any', properties: { label: 'Review', foo: 1, decisionRequest: request } },
        },
      ],
      edges: [{ id: 'e1', source: 'a', target: 'review' }],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[1]!.decisionRequest).toEqual({
      ...request,
      actions: [
        { ...request.actions[0], reasonRequired: false },
        { ...request.actions[1], maxIterations: 3 },
      ],
    });
    expect(result.nodes[1]!.config).toEqual({ foo: 1 });
    expect(result.nodes[1]!.label).toBe('Review');
  });

  it('gives a node without a request no `decisionRequest` key', () => {
    const snapshot = workflowSnapshotSchema.parse({
      nodes: [
        { id: 'n1', data: { type: 'product/any', properties: { foo: 1 } } },
        { id: 'n2', data: { type: 'product/any' } },
      ],
      edges: [],
    });

    const result = mapToExecutionModel('wf-1', snapshot);

    expect(result.nodes[0]).not.toHaveProperty('decisionRequest');
    expect(result.nodes[1]).not.toHaveProperty('decisionRequest');
  });
});

function snapshotJson(properties: string) {
  return JSON.parse(`{"nodes":[{"id":"n1","data":{"type":"product/any","properties":${properties}}}],"edges":[]}`);
}

describe('workflowSnapshotSchema: own __proto__ keys', () => {
  it('rejects a well-shaped decision request smuggled through properties.__proto__', () => {
    const smuggled = snapshotJson(
      '{"label":"ok","__proto__":{"decisionRequest":{"version":99,"actions":[{"effect":"bogus"}],"schema":"x"}}}',
    );

    expect(issuesOf(smuggled)).toEqual([
      { path: 'nodes.0.data.properties.__proto__', message: "the key '__proto__' is not allowed" },
    ]);
  });

  it('rejects one inside a decision request instead of inheriting the deadline it smuggles', () => {
    const poisoned = snapshotJson(
      '{"decisionRequest":{"version":1,"actions":[{"name":"approve","label":"Approve","effect":"resume","port":"approved"}],' +
        '"schema":{"type":"object","properties":{}},' +
        '"__proto__":{"deadline":{"after":"garbage","policy":"nuke"},"uiSchema":"x"}}}',
    );

    expect(issuePaths(poisoned)).toEqual(['nodes.0.data.properties.decisionRequest.__proto__']);
  });

  it('answers with an issue, not a throw, when the smuggled request has no actions array', () => {
    const smuggled = snapshotJson('{"__proto__":{"decisionRequest":{"actions":"x"}}}');

    expect(() => workflowSnapshotSchema.safeParse(smuggled)).not.toThrow();
    expect(issuePaths(smuggled)).toEqual(['nodes.0.data.properties.__proto__']);
  });
});
