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
    ['a plain JSON Schema', { type: 'object', properties: { status: { type: 'string' } } }],
    ['properties without a type', { properties: { status: { type: 'string' } } }],
    ['a default that has variants instead of properties', { type: 'default', variants: { text: {} } }],
    ['a default whose properties are unset', { type: 'default', properties: undefined }],
    ['a variant whose variants are unset', { type: 'variant', variants: null }],
    ['no output schema', undefined],
    ['an array', []],
  ])('does not take %s for the 3.0 shape', (_shape, outputSchema) => {
    expect(getIsDeprecatedOutputSchema(outputSchema)).toBe(false);
  });
});
