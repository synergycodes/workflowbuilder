import { NodeType, type PaletteItem } from '@workflowbuilder/sdk';

import { defaultPropertiesData } from './default-properties-data';
import { type DelaySchema, schema } from './schema';
import { uischema } from './uischema';

export const delayNodeType = 'ai-studio/delay';

export const delayPaletteItem: PaletteItem<DelaySchema> = {
  label: 'Delay',
  description: 'The run waits for a period, then continues',
  type: delayNodeType,
  icon: 'Hourglass',
  accent: 'green',
  templateType: NodeType.Node,
  defaultPropertiesData,
  schema,
  uischema,
};
