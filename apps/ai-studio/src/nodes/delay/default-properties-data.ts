import type { NodeDataProperties } from '@workflowbuilder/sdk';

import type { DelaySchema } from './schema';

export const defaultPropertiesData: NodeDataProperties<DelaySchema> = {
  label: 'Delay',
  description: '',
  delay: { after: '' },
};
