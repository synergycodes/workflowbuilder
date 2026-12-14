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

/** A Delay waits for its due time, and no one is asked to decide it. */
export function isDelayNode(nodes: readonly { id: string; data: { type?: string } }[], nodeId: string): boolean {
  return nodes.some((node) => node.id === nodeId && node.data.type === delayNodeType);
}
