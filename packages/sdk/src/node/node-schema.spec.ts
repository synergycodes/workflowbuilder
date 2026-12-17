import { expect, it } from 'vitest';

import type { NodeSchema } from './node-schema';

const base = { label: { type: 'string' }, description: { type: 'string' } } as const;

const topLevel = {
  type: 'object',
  properties: { ...base, note: { type: 'string', variableReferences: false } },
} satisfies NodeSchema;

const turnedOn = {
  type: 'object',
  // @ts-expect-error variableReferences only takes false
  properties: { ...base, note: { type: 'string', variableReferences: true } },
} satisfies NodeSchema;

const nested = {
  type: 'object',
  properties: {
    ...base,
    // @ts-expect-error variableReferences is accepted at the top level only
    config: { type: 'object', properties: { url: { type: 'string', variableReferences: false } } },
  },
} satisfies NodeSchema;

it('variableReferences: false is typed for top-level properties only', () => {
  expect([topLevel, turnedOn, nested]).toHaveLength(3);
});
