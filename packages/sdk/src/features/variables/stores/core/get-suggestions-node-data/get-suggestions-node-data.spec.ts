import { describe, expect, it } from 'vitest';

import type { PaletteItem } from '../../../../../node/common';
import type { WorkflowBuilderNode } from '../../../../../node/node-data';
import type { VariableSuggestion } from '../../../components/variable-text/variable-text.types';
import type { VariableDefinition } from '../../../types';
import { SUGGESTION_NODE_TYPE } from '../../types';
import { getSuggestionsNodeData } from './get-suggestions-node-data';

const NODE_ID = 'node-1';

const EMPTY = { type: SUGGESTION_NODE_TYPE.CUSTOM, bySourceHandle: {}, bySourceHandleType: {} };

function definition(overrides: Record<string, unknown>): PaletteItem {
  return {
    type: 'fetch',
    label: 'Fetch',
    description: '',
    icon: 'PlayCircle',
    defaultPropertiesData: {},
    schema: { type: 'object', properties: {} },
    ...overrides,
  } as unknown as PaletteItem;
}

function variantDefinition(variants: unknown[]): PaletteItem {
  return definition({ outputSchema: { type: 'variant', variants } });
}

function node(properties: Record<string, unknown> = {}): WorkflowBuilderNode {
  return {
    id: NODE_ID,
    type: 'node',
    position: { x: 0, y: 0 },
    data: { type: 'fetch', icon: 'PlayCircle', properties },
  } as unknown as WorkflowBuilderNode;
}

function schema(...keys: string[]) {
  return { type: 'object', properties: Object.fromEntries(keys.map((key) => [key, { type: 'string' }])) };
}

function flat(...keys: string[]) {
  return Object.fromEntries(keys.map((key) => [key, { type: 'string' }]));
}

function variable(id: string): VariableDefinition {
  return { id, name: id, type: 'string', defaultValue: '', description: '' };
}

const idsOf = (suggestions: VariableSuggestion[] | undefined) => suggestions?.map(({ id }) => id);
const ref = (key: string) => `nodes.${NODE_ID}.${key}`;

describe('getSuggestionsNodeData', () => {
  it('returns empty custom suggestions when the definition declares no output', () => {
    expect(getSuggestionsNodeData({ definition: definition({}), node: node() })).toStrictEqual(EMPTY);
  });

  it('returns empty custom suggestions for an unknown outputSchema type', () => {
    expect(
      getSuggestionsNodeData({ definition: definition({ outputSchema: { type: 'unknown' } }), node: node() }),
    ).toStrictEqual(EMPTY);
  });

  it('forwards the node label to the suggestions', () => {
    const { bySourceHandleType } = getSuggestionsNodeData({
      definition: definition({ outputSchema: { type: 'default', bySourceHandleType: { settled: schema('result') } } }),
      node: node({ label: 'My fetch' }),
    });

    expect(bySourceHandleType.settled?.[0]?.display).toMatch(/^My fetch/);
  });

  describe('outputSchema default', () => {
    it('indexes each source handle separately as common suggestions', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: { type: 'default', bySourceHandle: { success: schema('result'), error: schema('message') } },
        }),
        node: node(),
      });

      expect(result.type).toBe(SUGGESTION_NODE_TYPE.COMMON);
      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('result')]);
      expect(idsOf(result.bySourceHandle.error)).toEqual([ref('message')]);
      expect(result.bySourceHandleType).toStrictEqual({});
    });

    it('indexes handle types separately from handle ids', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: {
            type: 'default',
            bySourceHandle: { success: schema('result') },
            bySourceHandleType: { settled: schema('status'), error: schema('message') },
          },
        }),
        node: node(),
      });

      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('result')]);
      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('status')]);
      expect(idsOf(result.bySourceHandleType.error)).toEqual([ref('message')]);
      expect(result.bySourceHandleType.success).toBeUndefined();
    });

    it('ignores unknown handle types', () => {
      const result = getSuggestionsNodeData({
        definition: definition({ outputSchema: { type: 'default', bySourceHandleType: { every: schema('result') } } }),
        node: node(),
      });

      expect(result.bySourceHandleType).toStrictEqual({});
    });

    it('skips handles without a schema', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: {
            type: 'default',
            bySourceHandle: { success: schema('result'), error: undefined },
            bySourceHandleType: { settled: schema('status'), error: undefined },
          },
        }),
        node: node(),
      });

      expect(Object.keys(result.bySourceHandle)).toEqual(['success']);
      expect(Object.keys(result.bySourceHandleType)).toEqual(['settled']);
    });
  });

  describe('outputSchema variant', () => {
    it('always includes a variant without a rule as custom suggestions', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([{ variantRule: undefined, bySourceHandle: { success: schema('result') } }]),
        node: node(),
      });

      expect(result.type).toBe(SUGGESTION_NODE_TYPE.CUSTOM);
      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('result')]);
    });

    it('includes a variant only when the property at the rule path equals the rule value', () => {
      const definition = variantDefinition([
        {
          variantRule: { onlyIfPropertyNameEquals: { path: 'options.mode', value: 'json' } },
          bySourceHandle: { success: schema('parsed') },
        },
      ]);
      const matching = getSuggestionsNodeData({ definition, node: node({ options: { mode: 'json' } }) });
      const other = getSuggestionsNodeData({ definition, node: node({ options: { mode: 'text' } }) });

      expect(idsOf(matching.bySourceHandle.success)).toEqual([ref('parsed')]);
      expect(other.bySourceHandle.success).toBeUndefined();
    });

    it('merges every matching variant into the same handle in declaration order', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: undefined, bySourceHandle: { success: schema('first') } },
          {
            variantRule: { onlyIfPropertyNameEquals: { path: 'mode', value: 'json' } },
            bySourceHandle: { success: schema('second') },
          },
          {
            variantRule: { onlyIfPropertyNameEquals: { path: 'mode', value: 'text' } },
            bySourceHandle: { success: schema('skipped') },
          },
        ]),
        node: node({ mode: 'json' }),
      });

      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('first'), ref('second')]);
    });

    it('merges the handle types of every matching variant', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: undefined, bySourceHandleType: { settled: schema('first') } },
          {
            variantRule: { onlyIfPropertyNameEquals: { path: 'mode', value: 'json' } },
            bySourceHandleType: { settled: schema('second'), error: schema('message') },
          },
        ]),
        node: node({ mode: 'json' }),
      });

      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('first'), ref('second')]);
      expect(idsOf(result.bySourceHandleType.error)).toEqual([ref('message')]);
      expect(result.bySourceHandle).toStrictEqual({});
    });

    it('adds variables read from a node property to each listed handle', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: { fromValueOfPropertyPath: 'outputs', toSourceHandles: ['success', 'error'] } },
        ]),
        node: node({ outputs: { a: variable('a'), b: variable('b') } }),
      });

      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('a'), ref('b')]);
      expect(idsOf(result.bySourceHandle.error)).toEqual([ref('a'), ref('b')]);
      expect(result.bySourceHandleType).toStrictEqual({});
    });

    it('adds variables read from a node property to each listed handle type', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: { fromValueOfPropertyPath: 'outputs', toSourceHandlesTypes: ['settled', 'error'] } },
        ]),
        node: node({ outputs: { a: variable('a') } }),
      });

      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('a')]);
      expect(idsOf(result.bySourceHandleType.error)).toEqual([ref('a')]);
      expect(result.bySourceHandle).toStrictEqual({});
    });

    it('adds nothing when the property does not hold a valid variables index', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: { fromValueOfPropertyPath: 'outputs', toSourceHandles: ['success'] } },
        ]),
        node: node({ outputs: { a: { id: 'a' } } }),
      });

      expect(result).toStrictEqual(EMPTY);
    });

    it('gates variables read from a property by the equality rule', () => {
      const definition = variantDefinition([
        {
          variantRule: {
            onlyIfPropertyNameEquals: { path: 'mode', value: 'custom' },
            fromValueOfPropertyPath: 'outputs',
            toSourceHandlesTypes: ['success'],
          },
        },
      ]);
      const outputs = { a: variable('a') };
      const matching = getSuggestionsNodeData({ definition, node: node({ mode: 'custom', outputs }) });
      const other = getSuggestionsNodeData({ definition, node: node({ mode: 'fixed', outputs }) });

      expect(idsOf(matching.bySourceHandleType.success)).toEqual([ref('a')]);
      expect(other.bySourceHandleType.success).toBeUndefined();
    });

    it('appends property variables after schema variables on a shared handle', () => {
      const result = getSuggestionsNodeData({
        definition: variantDefinition([
          { variantRule: undefined, bySourceHandle: { success: schema('status') } },
          { variantRule: { fromValueOfPropertyPath: 'outputs', toSourceHandles: ['success'] } },
        ]),
        node: node({ outputs: { a: variable('a') } }),
      });

      expect(idsOf(result.bySourceHandle.success)).toEqual([ref('status'), ref('a')]);
    });
  });

  describe('outputSchema in the deprecated 3.0 shape', () => {
    it('indexes default properties under settled as common suggestions', () => {
      const result = getSuggestionsNodeData({
        definition: definition({ outputSchema: { type: 'default', properties: flat('result', 'status') } }),
        node: node(),
      });

      expect(result.type).toBe(SUGGESTION_NODE_TYPE.COMMON);
      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('result'), ref('status')]);
      expect(Object.keys(result.bySourceHandleType)).toEqual(['settled']);
      expect(result.bySourceHandle).toStrictEqual({});
    });

    it('uses only the first variant whose rule matches the node property', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: {
            type: 'variant',
            variants: {
              text: { variantRule: { dataPropertyName: 'mode', dataPropertyValue: 'text' }, properties: flat('text') },
              json: { variantRule: { dataPropertyName: 'mode', dataPropertyValue: 'json' }, properties: flat('json') },
              jsonAgain: {
                variantRule: { dataPropertyName: 'mode', dataPropertyValue: 'json' },
                properties: flat('ignored'),
              },
            },
          },
        }),
        node: node({ mode: 'json' }),
      });

      expect(result.type).toBe(SUGGESTION_NODE_TYPE.CUSTOM);
      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('json')]);
    });

    it('treats a variant without a rule as a match', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: {
            type: 'variant',
            variants: { fallback: { variantRule: undefined, properties: flat('fallback') } },
          },
        }),
        node: node({ mode: 'anything' }),
      });

      expect(idsOf(result.bySourceHandleType.settled)).toEqual([ref('fallback')]);
    });

    it('compares the rule value strictly', () => {
      const result = getSuggestionsNodeData({
        definition: definition({
          outputSchema: {
            type: 'variant',
            variants: {
              one: { variantRule: { dataPropertyName: 'count', dataPropertyValue: '1' }, properties: flat('one') },
            },
          },
        }),
        node: node({ count: 1 }),
      });

      expect(result).toStrictEqual(EMPTY);
    });

    it.each([
      [
        'no variant matches',
        { text: { variantRule: { dataPropertyName: 'mode', dataPropertyValue: 'text' }, properties: {} } },
      ],
      ['the only variant is unset', { text: undefined }],
    ])('returns custom suggestions without handles when %s', (_case, variants) => {
      const result = getSuggestionsNodeData({
        definition: definition({ outputSchema: { type: 'variant', variants } }),
        node: node({ mode: 'json' }),
      });

      expect(result).toStrictEqual(EMPTY);
    });
  });

  describe('outputSchema that is neither shape', () => {
    it.each([
      ['a plain JSON Schema', { type: 'object', properties: { status: { type: 'string' } } }],
      ['a default that has variants instead of properties', { type: 'default', variants: { text: {} } }],
      ['a default whose properties are unset', { type: 'default', properties: undefined }],
      ['a 3.0 variant without properties', { type: 'variant', variants: { text: { variantRule: undefined } } }],
    ])('offers no variables for %s', (_case, outputSchema) => {
      const result = getSuggestionsNodeData({ definition: definition({ outputSchema }), node: node() });

      expect(result.bySourceHandle).toStrictEqual({});
      expect(Object.values(result.bySourceHandleType).flat()).toEqual([]);
    });
  });
});
