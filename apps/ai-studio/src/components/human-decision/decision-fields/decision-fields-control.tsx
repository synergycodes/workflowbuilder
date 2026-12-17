import {
  rankWith,
  uiTypeIs,
  useSingleSelectedElement,
  useStore,
  withJsonFormsControlProps,
} from '@workflowbuilder/sdk';
import type { ControlProps, JsonFormsRendererExtension } from '@workflowbuilder/sdk';
import { Accordion } from '@workflowbuilder/ui';
import { useShallow } from 'zustand/react/shallow';

import styles from './decision-fields-control.module.css';

import { useIsRunShown } from '../../../hooks/use-is-run-shown';
import {
  type FieldMode,
  type SourceHint,
  fieldModeOf,
  fieldRows,
  isEveryFieldHidden,
  sourceHintOf,
  withFieldMode,
} from '../../../utils/human-decision/decision-fields';
import { readDecisionRequest } from '../../../utils/human-decision/decision-request';
import { predecessorsOf, resolveProposalSource } from '../../../utils/human-decision/proposal-source';
import { Hint, type HintVariant } from '../hint/hint';
import { FieldModeRow } from './field-mode-row';

// The backend refuses a Human task with nothing to judge, so `unconnected` and `unconnectedDelay` may say Run won't start;
// nothing refuses an empty form yet, so `noFields` promises nothing about Run.
export const SOURCE_HINTS = {
  unconnected: {
    variant: 'neutral',
    text: "Nothing leads into this block yet. Connect a block before it - its output fields will appear here (e.g. the AI step). Run won't start until this block has an incoming connection.",
  },
  unconnectedDelay: {
    variant: 'neutral',
    text: "Nothing leads into the Delay in front of this block yet. Connect a block before the Delay - its output fields will appear here (e.g. the AI step). Run won't start until then.",
  },
  ambiguous: {
    variant: 'neutral',
    text: 'Several blocks lead into this one - keep one connection before it so its output fields appear here.',
  },
  ambiguousDelay: {
    variant: 'neutral',
    text: 'Several blocks lead into the Delay in front of this block - keep one connection into the Delay so its output fields appear here.',
  },
  noFields: {
    variant: 'warning',
    text: 'The block before this one declares no output fields the form can show (text, number, yes/no) - for an AI step, pick a structured Response format.',
  },
} satisfies Record<SourceHint, { variant: HintVariant; text: string }>;

export const ALL_HIDDEN_HINT = 'No field is visible to the decider. Set at least one field to Read-only or Editable.';

function DecisionFieldsControl({ data, handleChange, path, enabled, label }: ControlProps) {
  const nodeId = useSingleSelectedElement()?.node?.id;
  const request = readDecisionRequest(data);
  const declared = request?.proposalSourceNodeId;
  const resolution = useStore(
    useShallow((state) =>
      nodeId === undefined
        ? { error: 'no_predecessor' as const }
        : resolveProposalSource(state.nodes, state.edges, nodeId, declared),
    ),
  );
  const predecessorCount = useStore((state) => (nodeId === undefined ? 0 : predecessorsOf(state.edges, nodeId).length));
  const sourceId = resolution.sourceNodeId;
  const outputSchema = useStore((state) =>
    sourceId === undefined
      ? undefined
      : state.nodes.find((node) => node.id === sourceId)?.data.properties['outputSchema'],
  );
  const isRunShown = useIsRunShown();

  if (request === undefined || isRunShown) {
    return null;
  }

  const { schema } = request;
  const rows = fieldRows(outputSchema, schema);
  const sourceHint = sourceHintOf(resolution, predecessorCount, rows);
  const everyHidden = sourceHint === undefined && isEveryFieldHidden(rows, schema);
  const pick = (key: string, mode: FieldMode) =>
    handleChange(path, { ...data, schema: withFieldMode(schema, rows, key, mode) });

  return (
    <Accordion label={label}>
      <div className={styles['fields']} data-decision-fields>
        {sourceHint && <Hint variant={SOURCE_HINTS[sourceHint].variant}>{SOURCE_HINTS[sourceHint].text}</Hint>}
        {rows.map((row) => (
          <FieldModeRow
            key={row.key}
            row={row}
            mode={fieldModeOf(schema, row.key)}
            disabled={!enabled}
            onPick={(mode) => pick(row.key, mode)}
          />
        ))}
        {/* Screen readers often skip a live region mounted with its text, so the region stays mounted. */}
        <div role="status" className={styles['status']}>
          {everyHidden && <Hint variant="warning">{ALL_HIDDEN_HINT}</Hint>}
        </div>
      </div>
    </Accordion>
  );
}

export const decisionFieldsRenderer: JsonFormsRendererExtension = {
  tester: rankWith(5, uiTypeIs('DecisionFields')),
  renderer: withJsonFormsControlProps(DecisionFieldsControl),
};
