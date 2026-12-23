import { getScope } from '@workflowbuilder/sdk';
import type { UISchema } from '@workflowbuilder/sdk';

import type { DelaySchema } from './schema';

const scope = getScope<DelaySchema>;

// A custom element: the `UISchema` union is closed (follow-up: uischema-custom-element-typing).
const delayPeriodElement = {
  type: 'DelayPeriod',
  scope: scope('properties.delay.properties.after'),
  label: 'Wait for',
} as unknown as UISchema;

export const uischema: UISchema = {
  type: 'VerticalLayout',
  elements: [
    {
      type: 'Text',
      scope: scope('properties.label'),
      label: 'Title',
      placeholder: 'Node Title...',
    },
    delayPeriodElement,
  ],
};
