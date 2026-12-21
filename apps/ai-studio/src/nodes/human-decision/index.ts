import type { PaletteItem } from '@workflowbuilder/sdk';

import type { DeadlineExpiry, Decision } from '@workflow-builder/types/workflow-execution/decision-request';

import { EXPIRED_PORT } from '../../utils/human-decision/deadline';
import { defaultPropertiesData } from './default-properties-data';
import { type HumanDecisionSchema, schema } from './schema';
import { uischema } from './uischema';

// Also the key of the node's template in `nodeTemplates`; a custom template keyed by the palette type wins.
export const humanDecisionNodeType = 'ai-studio/human-decision';

type DecisionOutputProperty = { type: 'string' | 'object' | 'boolean'; title: string; description: string };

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

const expiryOutputProperties = {
  expired: { type: 'boolean', title: 'Expired', description: 'True: the deadline passed before anyone decided' },
  resolvedBy: { type: 'string', title: 'Resolved by', description: 'timer, as the deadline closed the step' },
} satisfies Record<keyof DeadlineExpiry, DecisionOutputProperty>;

export const humanDecisionPaletteItem: PaletteItem<HumanDecisionSchema> = {
  label: 'Human decision',
  description: 'A person decides before the run continues',
  type: humanDecisionNodeType,
  icon: 'UserCheck',
  accent: 'violet',
  defaultPropertiesData,
  schema,
  uischema,
  // The completion's output is the decision, so `{{nodes.<id>.action}}` resolves downstream. `settled` reaches
  // Expired too, which carries none of it: the SDK cannot take a type's fields off one handle
  // (follow-up: output-schema-per-handle-exclusion).
  outputSchema: {
    type: 'default',
    bySourceHandle: { [EXPIRED_PORT]: { type: 'object', properties: expiryOutputProperties } },
    bySourceHandleType: { settled: { type: 'object', properties: decisionOutputProperties } },
  },
};
