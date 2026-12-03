import { describe, expect, it } from 'vitest';

import { getIsLegacyOutputSchema } from './get-is-legacy-output-schema';

describe('getIsLegacyOutputSchema', () => {
  it.each([
    ['flat properties', { type: 'default', properties: { status: { type: 'string', label: 'Status' } } }],
    [
      'variants keyed by name',
      { type: 'variant', variants: { text: { variantRule: undefined, properties: { text: { type: 'string' } } } } },
    ],
    [
      'variants in an array that keep the 3.0 rule',
      {
        type: 'variant',
        variants: [
          {
            variantRule: { dataPropertyName: 'channel', dataPropertyValue: 'email' },
            bySourceHandleType: { settled: { type: 'object' } },
          },
        ],
      },
    ],
    [
      'variants in an array that keep flat properties',
      { type: 'variant', variants: [{ variantRule: undefined, properties: { ok: { type: 'boolean' } } }] },
    ],
  ])('recognizes the 3.0 shape with %s', (_shape, outputSchema) => {
    expect(getIsLegacyOutputSchema(outputSchema)).toBe(true);
  });

  it.each([
    ['a schema per handle type', { type: 'default', bySourceHandleType: { settled: { type: 'object' } } }],
    ['a schema per handle', { type: 'default', bySourceHandle: { source: { type: 'object' } } }],
    ['a default with no handles', { type: 'default' }],
    ['an array of variants', { type: 'variant', variants: [{ variantRule: undefined }] }],
    ['no output schema', undefined],
  ])('accepts %s', (_shape, outputSchema) => {
    expect(getIsLegacyOutputSchema(outputSchema)).toBe(false);
  });
});
