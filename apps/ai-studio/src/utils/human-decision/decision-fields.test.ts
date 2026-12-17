import type { JsonSchema, WorkflowBuilderEdge, WorkflowBuilderNode } from '@workflowbuilder/sdk';
import { describe, expect, it } from 'vitest';

// The real receivers, not copies, as in ../../nodes/human-decision/decision-request-contract.test.ts
// (follow-up: decision-request-contract-test-home).
import { decisionRequestSchema } from '../../../../backend/src/domain/decision/decision-request-schema';
import { findDecisionRequest } from '../../../../backend/src/domain/decision/find-decision-request';
import { validateSubmittedDecision } from '../../../../backend/src/domain/decision/validate-submitted-decision';
import { workflowSnapshotSchema } from '../../../../backend/src/domain/mapper/snapshot-schema';
import { refundReviewRequest } from '../../data/refund-review-flow';
import { humanDecisionNodeType } from '../../nodes/human-decision';
import { defaultDecisionRequest } from '../../nodes/human-decision/default-properties-data';
import {
  FIELD_MODES,
  type FieldMode,
  type FieldRow,
  fieldModeOf,
  fieldRows,
  isEveryFieldHidden,
  sourceHintOf,
  withFieldMode,
} from './decision-fields';

const outputSchema = {
  type: 'object',
  properties: {
    refundAmount: { type: 'number', title: 'Refund amount' },
    orderDate: { type: 'string', title: 'Order date', description: 'Taken from the message', 'x-pii': true },
    replyDraft: { type: 'string', title: 'Reply draft' },
    internalReasoning: { type: 'string', title: 'Internal reasoning' },
    note: { type: ['string', 'null'] },
    lines: { type: 'array', items: { type: 'string' } },
    quantity: { type: 'integer' },
  },
};

const empty: JsonSchema = defaultDecisionRequest.schema;
const refundReview: JsonSchema = refundReviewRequest.schema;

const parsed = (schema: JsonSchema) => decisionRequestSchema.safeParse({ ...defaultDecisionRequest, schema });
const issuesOf = (result: ReturnType<typeof parsed>) => (result.success ? '' : JSON.stringify(result.error.issues));

function pick(schema: JsonSchema, key: string, mode: FieldMode): JsonSchema {
  return withFieldMode(schema, fieldRows(outputSchema, schema), key, mode);
}

const keysOf = (schema: unknown) => fieldRows(outputSchema, schema).map((row) => row.key);

describe('fieldRows', () => {
  it("lists the fields the decider's form can show, in the source's order, titled or named by key", () => {
    expect(fieldRows(outputSchema, empty).map(({ key, title }) => [key, title])).toEqual([
      ['refundAmount', 'Refund amount'],
      ['orderDate', 'Order date'],
      ['replyDraft', 'Reply draft'],
      ['internalReasoning', 'Internal reasoning'],
      ['note', 'note'],
      ['quantity', 'quantity'],
    ]);
  });

  it('lists a field the request stores and the source no longer declares last, without a declaration', () => {
    const stored = { type: 'object', properties: { summary: { type: 'string', title: 'Summary' } } };

    expect(fieldRows(outputSchema, stored).at(-1)).toEqual({
      key: 'summary',
      title: 'Summary',
      declaration: undefined,
    });
  });

  it('with no source, lists only what the request stores', () => {
    const stored = { type: 'object', properties: { replyDraft: { type: 'string', title: 'Reply draft' } } };

    expect(fieldRows(undefined, stored)).toEqual([{ key: 'replyDraft', title: 'Reply draft', declaration: undefined }]);
  });
});

describe('sourceHintOf', () => {
  const declared: FieldRow = { key: 'replyDraft', title: 'Reply draft', declaration: { type: 'string' } };
  const storedOnly: FieldRow = { key: 'replyDraft', title: 'Reply draft', declaration: undefined };

  it.each([
    ['nothing connected', { error: 'no_predecessor' }, 0, [storedOnly], 'unconnected'],
    [
      'a named source that is not in front, nothing connected',
      { error: 'explicit_source_not_a_predecessor' },
      0,
      [storedOnly],
      'unconnected',
    ],
    ['a named source that is not in front', { error: 'explicit_source_not_a_predecessor' }, 1, [storedOnly], undefined],
    [
      'a named source that is not in front, several blocks in front',
      { error: 'explicit_source_not_a_predecessor' },
      2,
      [storedOnly],
      'ambiguous',
    ],
    ['a Delay in front with nothing in front of it', { error: 'no_predecessor' }, 1, [storedOnly], 'unconnectedDelay'],
    [
      'several predecessors, none declared the source',
      { error: 'ambiguous_predecessor' },
      2,
      [storedOnly],
      'ambiguous',
    ],
    [
      'a Delay in front with several blocks in front of it',
      { error: 'ambiguous_predecessor' },
      1,
      [storedOnly],
      'ambiguousDelay',
    ],
    ['a source that declares fields', { sourceNodeId: 'draft-1' }, 1, [declared, storedOnly], undefined],
    ['a source that declares none', { sourceNodeId: 'draft-1' }, 1, [storedOnly], 'noFields'],
    ['a source that declares none, nothing stored', { sourceNodeId: 'draft-1' }, 1, [], 'noFields'],
  ] as const)('%s', (_case, resolution, predecessorCount, rows, hint) => {
    expect(sourceHintOf(resolution, predecessorCount, rows)).toBe(hint);
  });

  it('a source that declares only fields the form cannot show', () => {
    const unshowable = {
      type: 'object',
      properties: { lines: { type: 'array', items: { type: 'string' } }, quantity: { type: ['integer', 'null'] } },
    };

    expect(sourceHintOf({ sourceNodeId: 'draft-1' }, 1, fieldRows(unshowable, empty))).toBe('noFields');
  });
});

describe('isEveryFieldHidden', () => {
  const stored = { type: 'object', properties: { summary: { type: 'string', title: 'Summary' } } };
  const readOnlyDate = { type: 'object', properties: { orderDate: { type: 'string', readOnly: true } } };
  const storedUnshowable = { type: 'object', properties: { meta: { type: 'object' } } };

  it.each([
    ['no rows', undefined, empty, false],
    ['a source that declares fields, every one Hidden', outputSchema, empty, true],
    ['a source that declares fields, one Read-only', outputSchema, readOnlyDate, false],
    ['only fields the source does not declare', undefined, stored, false],
    ['declared fields all Hidden, plus a stored field the source does not declare', outputSchema, stored, false],
    ['declared fields all Hidden, plus a stored field the form cannot show', outputSchema, storedUnshowable, true],
    ['a source that declares no field the form can show', { type: 'object', properties: {} }, empty, false],
  ] as const)('%s', (_case, source, schema, expected) => {
    expect(isEveryFieldHidden(fieldRows(source, schema), schema)).toBe(expected);
  });
});

describe('fieldModeOf', () => {
  it('reads every field of the palette preset as Hidden', () => {
    expect(keysOf(empty).map((key) => fieldModeOf(empty, key))).toEqual(Array.from({ length: 6 }, () => 'hidden'));
  });

  it('reads the contract: left out is Hidden, readOnly is Read-only, listed in required is Required', () => {
    const schema = {
      type: 'object',
      properties: {
        refundAmount: { type: 'number' },
        orderDate: { type: 'string', readOnly: true },
        replyDraft: { type: 'string' },
      },
      required: ['refundAmount'],
    };

    expect(keysOf(schema).map((key) => fieldModeOf(schema, key))).toEqual([
      'required',
      'readOnly',
      'editable',
      'hidden',
      'hidden',
      'hidden',
    ]);
  });
});

describe('withFieldMode', () => {
  it('writes the Refund Review picks in the contract shape, carrying the keywords the source declares', () => {
    let schema = pick(empty, 'refundAmount', 'required');
    schema = pick(schema, 'orderDate', 'readOnly');
    schema = pick(schema, 'replyDraft', 'editable');

    expect(schema).toEqual({
      type: 'object',
      properties: {
        refundAmount: { type: 'number', title: 'Refund amount' },
        orderDate: {
          type: 'string',
          title: 'Order date',
          description: 'Taken from the message',
          'x-pii': true,
          readOnly: true,
        },
        replyDraft: { type: 'string', title: 'Reply draft' },
      },
      required: ['refundAmount'],
    });
    expect(defaultDecisionRequest.schema).toEqual({ type: 'object', properties: {} });
  });

  it('round trip: a pick reads back as picked and leaves every other field as it was', () => {
    const start = pick(pick(empty, 'refundAmount', 'required'), 'orderDate', 'readOnly');

    for (const key of keysOf(start)) {
      for (const mode of FIELD_MODES) {
        const next = pick(start, key, mode);
        expect(fieldModeOf(next, key), `${key}=${mode}`).toBe(mode);
        for (const other of keysOf(start).filter((candidate) => candidate !== key)) {
          expect(fieldModeOf(next, other), `${key}=${mode}, ${other}`).toBe(fieldModeOf(start, other));
        }
      }
    }
  });

  it('drops null from a nullable type picked Required, and Editable brings it back', () => {
    const required = pick(empty, 'note', 'required');

    expect(required.properties?.['note']).toEqual({ type: 'string' });
    expect(pick(required, 'note', 'editable').properties?.['note']).toEqual({ type: ['string', 'null'] });
  });

  it('leaves required out once no field is required', () => {
    expect(pick(pick(empty, 'refundAmount', 'required'), 'refundAmount', 'editable')).not.toHaveProperty('required');
  });

  it('hiding a required field leaves required, and the result still parses', () => {
    const next = pick(pick(empty, 'refundAmount', 'required'), 'refundAmount', 'hidden');

    expect(next).not.toHaveProperty('required');
    const result = parsed(next);
    expect(result.success, issuesOf(result)).toBe(true);
  });

  it('keeps a field the source no longer declares until the author hides it', () => {
    const stored: JsonSchema = { type: 'object', properties: { summary: { type: 'string', title: 'Summary' } } };

    const kept = pick(stored, 'refundAmount', 'editable');
    expect(Object.keys(kept.properties ?? {})).toEqual(['refundAmount', 'summary']);
    expect(Object.keys(pick(kept, 'summary', 'hidden').properties ?? {})).toEqual(['refundAmount']);
  });

  it('drops a stored field of a type the editor cannot show once another field is picked', () => {
    const stored: JsonSchema = {
      type: 'object',
      properties: {
        lines: { type: 'array', items: { type: 'string' } },
        refundAmount: { type: 'number', title: 'Refund amount' },
      },
      required: ['lines'],
    };

    const next = pick(stored, 'refundAmount', 'editable');

    expect(Object.keys(next.properties ?? {})).toEqual(['refundAmount']);
    expect(next).not.toHaveProperty('required');
    const result = parsed(next);
    expect(result.success, issuesOf(result)).toBe(true);
  });
});

function outcomeOf(schema: JsonSchema, edits: Record<string, unknown>): string {
  const nodes: WorkflowBuilderNode[] = [
    {
      id: 'draft-1',
      type: 'node',
      position: { x: 0, y: 0 },
      data: {
        segments: [],
        properties: { label: 'Draft', description: '', systemPrompt: '', webSearch: false },
        type: 'ai-studio/ai-agent',
        icon: 'AiAgent',
      },
    },
    {
      id: 'human-1',
      type: humanDecisionNodeType,
      position: { x: 350, y: 0 },
      data: {
        segments: [],
        properties: { label: 'Review', description: '', decisionRequest: { ...defaultDecisionRequest, schema } },
        type: humanDecisionNodeType,
        icon: 'UserCheck',
      },
    },
  ];
  const edges: WorkflowBuilderEdge[] = [
    {
      id: 'edge-1',
      source: 'draft-1',
      sourceHandle: 'source',
      target: 'human-1',
      targetHandle: 'target',
      type: 'labelEdge',
      data: {},
    },
  ];
  const parsed = workflowSnapshotSchema.safeParse(structuredClone({ nodes, edges }));
  if (!parsed.success) throw new Error(`snapshot refused: ${JSON.stringify(parsed.error.issues)}`);
  const found = findDecisionRequest(parsed.data, 'human-1');
  if (found.error !== undefined) throw new Error(found.error);
  return validateSubmittedDecision(found.request, { action: 'approve', edits }).error?.code ?? 'accepted';
}

describe('the backend takes the stored schema as it is', () => {
  const EDIT_OUTCOME: Record<FieldMode, string> = {
    hidden: 'unknown_field',
    readOnly: 'field_not_editable',
    editable: 'accepted',
    required: 'accepted',
  };

  it.each([
    ['the palette preset', empty],
    ['the "Refund Review" request', refundReview],
  ])('every pick from %s parses with decisionRequestSchema', (_name, start) => {
    for (const key of keysOf(start)) {
      for (const mode of FIELD_MODES) {
        const result = parsed(pick(start, key, mode));
        expect(result.success, `${key}=${mode}: ${issuesOf(result)}`).toBe(true);
      }
    }
  });

  it('a sequence of picks parses at every step', () => {
    const steps: [string, FieldMode][] = [
      ['refundAmount', 'required'],
      ['orderDate', 'readOnly'],
      ['refundAmount', 'hidden'],
    ];

    let schema = empty;
    for (const [key, mode] of steps) {
      schema = pick(schema, key, mode);
      const result = parsed(schema);
      expect(result.success, `${key}=${mode}: ${issuesOf(result)}`).toBe(true);
    }
  });

  it.each(FIELD_MODES)('an edit to a field picked %s gets the answer the pick promises', (mode) => {
    for (const key of keysOf(empty)) {
      expect(outcomeOf(pick(empty, key, mode), { [key]: 'x' }), key).toBe(EDIT_OUTCOME[mode]);
    }
  });

  it('emptying a Required field is refused; emptying an Editable one is not', () => {
    expect(outcomeOf(pick(empty, 'replyDraft', 'required'), { replyDraft: null })).toBe('required_field_missing');
    expect(outcomeOf(pick(empty, 'replyDraft', 'editable'), { replyDraft: null })).toBe('accepted');
  });
});
