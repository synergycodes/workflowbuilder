import type { PaletteItem } from '@workflowbuilder/sdk';

import { defaultPropertiesData } from './default-properties-data';
import { type TriggerNodeSchema, schema } from './schema';
import { uischema } from './uischema';

export const trigger: PaletteItem<TriggerNodeSchema> = {
  type: 'trigger',
  icon: 'Lightning',
  label: 'Trigger',
  description: 'Starts the workflow',
  isStartNode: true,
  defaultPropertiesData,
  schema,
  uischema,
  // What the run's trigger payload carries. Listed so a decision node's condition editor
  // offers these fields in its variable picker.
  outputSchema: {
    type: 'default',
    bySourceHandleType: {
      settled: {
        type: 'object',
        properties: {
          amount: { type: 'number', title: 'Amount', description: 'Value of the request' },
          customer: { type: 'string', title: 'Customer', description: 'Who sent it' },
        },
      },
    },
  },
};
