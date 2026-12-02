import { describe, expect, it } from 'vitest';

import { getIsDeprecatedOutputSchema } from './get-is-deprecated-output-schema';

describe('getIsDeprecatedOutputSchema', () => {
  it.each([
    ['flat properties', { type: 'default', properties: { status: { type: 'string', label: 'Status' } } }],
    [
      'variants keyed by name',
      { type: 'variant', variants: { text: { variantRule: undefined, properties: { text: { type: 'string' } } } } },
    ],
  ])('recognizes the 3.0 shape with %s', (_shape, outputSchema) => {
    expect(getIsDeprecatedOutputSchema(outputSchema)).toBe(true);
  });

  it.each([
    ['a schema per handle type', { type: 'default', bySourceHandleType: { settled: { type: 'object' } } }],
    ['a schema per handle', { type: 'default', bySourceHandle: { source: { type: 'object' } } }],
    ['a default with no handles', { type: 'default' }],
    ['an array of variants', { type: 'variant', variants: [{ variantRule: undefined }] }],
    ['no output schema', undefined],
  ])('accepts %s', (_shape, outputSchema) => {
    expect(getIsDeprecatedOutputSchema(outputSchema)).toBe(false);
  });
});
