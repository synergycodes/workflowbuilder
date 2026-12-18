import { NodeType } from '@workflowbuilder/sdk';
import type { PaletteItem } from '@workflowbuilder/sdk';

import { defaultPropertiesData } from './default-properties-data';
import { outputSchema } from './output-schema';
import { schema } from './schema';
import { uischema } from './uischema';

export const aiAgent: PaletteItem = {
  label: 'node.aiAgent.label',
  description: 'node.aiAgent.description',
  type: 'ai-agent',
  icon: 'AiAgent',
  templateType: NodeType.AiNode,
  defaultPropertiesData,
  schema,
  outputSchema,
  uischema,
};
