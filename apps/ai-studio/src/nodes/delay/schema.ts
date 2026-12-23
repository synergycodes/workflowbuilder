import { sharedProperties } from '@workflowbuilder/sdk';
import type { NodeSchema } from '@workflowbuilder/sdk';

// No `pattern` on `after`: the Wait for field marks a refused period with the engine's own grammar.
// `delay` is the reserved key the backend finds a Delay by.
export const schema = {
  type: 'object',
  properties: {
    ...sharedProperties,
    delay: {
      type: 'object',
      properties: { after: { type: 'string' } },
    },
  },
} satisfies NodeSchema;

export type DelaySchema = typeof schema;
