import type { PaletteItem } from '@workflowbuilder/sdk';

import type { Decision } from '@workflow-builder/types/workflow-execution/decision-request';

import { defaultPropertiesData } from './default-properties-data';
import { type HumanDecisionSchema, schema } from './schema';
import { uischema } from './uischema';

// Also the key of the node's template in `nodeTemplates`; a custom template keyed by the palette type wins.
export const humanDecisionNodeType = 'ai-studio/human-decision';

type DecisionOutputProperty = { type: 'string' | 'object'; title: string; description: string };

const decisionOutputProperties = {
  action: { type: 'string', title: 'Action', description: 'The name of the action the person chose' },
  effect: { type: 'string', title: 'Effect', description: 'resume, resume-with-edits or reject' },
  edits: {
    type: 'object',
    title: 'Edits',
    description: 'Field values the person corrected, sent with the chosen action',
  },
  reason: { type: 'string', title: 'Reason', description: 'Why the person chose the action, when it requires one' },
  comment: { type: 'string', title: 'Comment', description: 'A note the person left with the decision' },
  resolvedBy: { type: 'string', title: 'Resolved by', description: 'Who settled the decision, such as human' },
} satisfies Record<keyof Required<Decision>, DecisionOutputProperty>;

export const humanDecisionPaletteItem: PaletteItem<HumanDecisionSchema> = {
  label: 'Human decision',
  description: 'A person decides before the run continues',
  type: humanDecisionNodeType,
  icon: 'UserCheck',
  accent: 'violet',
  defaultPropertiesData,
  schema,
  uischema,
  // The completion's output is the decision, so `{{nodes.<id>.action}}` resolves downstream.
  outputSchema: {
    type: 'default',
    bySourceHandleType: { settled: { type: 'object', properties: decisionOutputProperties } },
  },
};
