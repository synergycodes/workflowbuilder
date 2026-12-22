import { describe, expect, it } from 'vitest';

// The real backend rule, not a copy: both sides must pick the same step for the same flow.
import { resolveProposalSource as backendResolve } from '../../../../backend/src/domain/decision/proposal-source';
import { delayNodeType, delayPaletteItem } from '../../nodes/delay';
import { humanDecisionNodeType } from '../../nodes/human-decision';
import { defaultDecisionRequest } from '../../nodes/human-decision/default-properties-data';
import { resolveProposalSource } from './proposal-source';

const DECIDE = 'decide';

type Flow = {
  // Every node but the decision node, by id, with its type.
  steps: Record<string, string>;
  lines: [from: string, to: string][];
  declared?: string;
};

const AGENT = 'ai-studio/ai-agent';

const cases: [name: string, flow: Flow, expected: ReturnType<typeof resolveProposalSource>][] = [
  ['the one step in front', { steps: { a: AGENT }, lines: [['a', DECIDE]] }, { sourceNodeId: 'a' }],
  ['nothing in front', { steps: { a: AGENT }, lines: [] }, { error: 'no_predecessor' }],
  [
    'two steps in front, none named',
    {
      steps: { a: AGENT, b: AGENT },
      lines: [
        ['a', DECIDE],
        ['b', DECIDE],
      ],
    },
    { error: 'ambiguous_predecessor' },
  ],
  [
    'two steps in front, one named',
    {
      steps: { a: AGENT, b: AGENT },
      lines: [
        ['a', DECIDE],
        ['b', DECIDE],
      ],
      declared: 'b',
    },
    { sourceNodeId: 'b' },
  ],
  [
    'a named step that is not in front',
    { steps: { a: AGENT, b: AGENT }, lines: [['a', DECIDE]], declared: 'b' },
    { error: 'explicit_source_not_a_predecessor' },
  ],
  [
    'two lines from the same step',
    {
      steps: { a: AGENT },
      lines: [
        ['a', DECIDE],
        ['a', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'a line from the node to itself',
    {
      steps: { a: AGENT },
      lines: [
        ['a', DECIDE],
        [DECIDE, DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'the step in front of a Delay',
    {
      steps: { a: AGENT, wait: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['wait', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'the step in front of two Delays in a row',
    {
      steps: { a: AGENT, first: delayNodeType, second: delayNodeType },
      lines: [
        ['a', 'first'],
        ['first', 'second'],
        ['second', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'a named Delay',
    {
      steps: { a: AGENT, b: AGENT, wait: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['wait', DECIDE],
        ['b', DECIDE],
      ],
      declared: 'wait',
    },
    { sourceNodeId: 'a' },
  ],
  [
    'two steps in front of a Delay',
    {
      steps: { a: AGENT, b: AGENT, wait: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['b', 'wait'],
        ['wait', DECIDE],
      ],
    },
    { error: 'ambiguous_predecessor' },
  ],
  [
    'nothing in front of a Delay',
    { steps: { wait: delayNodeType }, lines: [['wait', DECIDE]] },
    { error: 'no_predecessor' },
  ],
  [
    'a Delay that the decision node loops back into',
    {
      steps: { a: AGENT, wait: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['wait', DECIDE],
        [DECIDE, 'wait'],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'two Delays in a loop with nothing else in front',
    {
      steps: { first: delayNodeType, second: delayNodeType },
      lines: [
        ['first', 'second'],
        ['second', 'first'],
        ['second', DECIDE],
      ],
    },
    { error: 'no_predecessor' },
  ],
  [
    'one step in front of Delays that branch and meet again',
    {
      steps: { a: AGENT, left: delayNodeType, right: delayNodeType, meet: delayNodeType },
      lines: [
        ['a', 'left'],
        ['a', 'right'],
        ['left', 'meet'],
        ['right', 'meet'],
        ['meet', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'two steps in front of Delays that meet',
    {
      steps: { a: AGENT, b: AGENT, left: delayNodeType, right: delayNodeType, meet: delayNodeType },
      lines: [
        ['a', 'left'],
        ['b', 'right'],
        ['left', 'meet'],
        ['right', 'meet'],
        ['meet', DECIDE],
      ],
    },
    { error: 'ambiguous_predecessor' },
  ],
  [
    'a Delay that a loop of Delays also leads into',
    {
      steps: { a: AGENT, wait: delayNodeType, again: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['wait', 'again'],
        ['again', 'wait'],
        ['wait', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'Delays linked both ways in a row',
    {
      steps: { a: AGENT, first: delayNodeType, second: delayNodeType },
      lines: [
        ['a', 'first'],
        ['first', 'second'],
        ['second', 'first'],
        ['second', DECIDE],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'a Delay the decision node loops back into through another Delay',
    {
      steps: { a: AGENT, wait: delayNodeType, back: delayNodeType },
      lines: [
        ['a', 'wait'],
        ['wait', DECIDE],
        [DECIDE, 'back'],
        ['back', 'wait'],
      ],
    },
    { sourceNodeId: 'a' },
  ],
  [
    'a step of another type with a Delay-like id',
    {
      steps: { a: AGENT, delay: AGENT },
      lines: [
        ['a', 'delay'],
        ['delay', DECIDE],
      ],
    },
    { sourceNodeId: 'delay' },
  ],
];

function editorResolve({ steps, lines, declared }: Flow) {
  const nodes = [...Object.entries(steps), [DECIDE, humanDecisionNodeType]].map(([id, type]) => ({
    id,
    data: { type },
  }));
  const edges = lines.map(([source, target]) => ({ source, target }));
  return resolveProposalSource(nodes, edges, DECIDE, declared);
}

function backendResolveFlow({ steps, lines, declared }: Flow) {
  const decisionRequest = {
    ...defaultDecisionRequest,
    ...(declared === undefined ? {} : { proposalSourceNodeId: declared }),
  };
  const nodes = [
    // The editor finds a Delay by its type, the backend by its field: the palette item's default data gives one the other.
    ...Object.entries(steps).map(([id, type]) =>
      type === delayNodeType ? { id, type, delay: delayPaletteItem.defaultPropertiesData.delay } : { id, type },
    ),
    { id: DECIDE, type: humanDecisionNodeType, decisionRequest },
  ];
  const edges = lines.map(([sourceNodeId, targetNodeId]) => ({ sourceNodeId, targetNodeId }));
  return backendResolve(nodes, edges, DECIDE);
}

describe('resolveProposalSource, against the backend rule', () => {
  it.each(cases)('%s', (_name, flow, expected) => {
    expect(editorResolve(flow)).toEqual(expected);
    expect(backendResolveFlow(flow)).toEqual(expected);
  });
});
