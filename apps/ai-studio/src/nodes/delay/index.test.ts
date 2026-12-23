import { describe, expect, it } from 'vitest';

import { delayNodeType, delayPaletteItem } from '.';
// The real receiver, not a copy, as in the decision-request contract test.
import { admittedSnapshotSchema } from '../../../../backend/src/domain/mapper/snapshot-schema';
import { aiStudioIcons } from '../../app/icons';
import { nodeTemplates } from '../../data/node-templates';
import { aiStudioNodeTypes } from '../../data/node-types';
import { reviewPaletteItem } from '../review';

function snapshotWithDelay(after: string) {
  return {
    nodes: [
      { id: 'start', data: { type: 'ai-studio/trigger', isStartNode: true, properties: { label: 'Start' } } },
      {
        id: 'delay',
        data: {
          type: delayPaletteItem.type,
          properties: { ...delayPaletteItem.defaultPropertiesData, delay: { after } },
        },
      },
    ],
    edges: [{ id: 'e1', source: 'start', target: 'delay' }],
  };
}

describe('delayPaletteItem', () => {
  it('is registered in the AI Studio palette exactly once, right after Review, as ai-studio/delay', () => {
    const items = aiStudioNodeTypes.flatMap((entry) => ('groupItems' in entry ? entry.groupItems : [entry]));

    expect(delayNodeType).toBe('ai-studio/delay');
    expect(items.filter((item) => item.type === delayNodeType)).toEqual([delayPaletteItem]);
    expect(items.indexOf(delayPaletteItem)).toBe(items.indexOf(reviewPaletteItem) + 1);
  });

  it('is a plain node with a registered icon, drawn like the others, and starts with no period', () => {
    expect(delayPaletteItem.label).toBe('Delay');
    expect(delayPaletteItem.description).toBe('The run waits for a period, then continues');
    expect(aiStudioIcons).toHaveProperty(delayPaletteItem.icon);
    expect(nodeTemplates).not.toHaveProperty(delayNodeType);
    expect(delayPaletteItem.defaultPropertiesData).toEqual({ label: 'Delay', description: '', delay: { after: '' } });
  });

  it('passes the publish rules once its period is written, and not before', () => {
    expect(admittedSnapshotSchema.safeParse(snapshotWithDelay('2d')).success).toBe(true);
    expect(admittedSnapshotSchema.safeParse(snapshotWithDelay('{{trigger.waitDays}}d')).success).toBe(true);
    expect(admittedSnapshotSchema.safeParse(snapshotWithDelay('')).error?.issues).toEqual([
      expect.objectContaining({ path: ['nodes', 1, 'data', 'properties', 'delay', 'after'] }),
    ]);
  });
});
