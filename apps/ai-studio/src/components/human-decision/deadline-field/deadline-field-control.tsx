import {
  rankWith,
  uiTypeIs,
  useSingleSelectedElement,
  useStore,
  withJsonFormsControlProps,
} from '@workflowbuilder/sdk';
import type { ControlProps, JsonFormsRendererExtension } from '@workflowbuilder/sdk';
import { Accordion } from '@workflowbuilder/ui';

import { useIsRunShown } from '../../../hooks/use-is-run-shown';
import { deadlineAfterOf, deadlinePortOf, withDeadlineAfter } from '../../../utils/human-decision/deadline';
import { isPlainObject } from '../../../utils/is-plain-object';
import { PeriodInput } from '../../period-input/period-input';
import { Hint } from '../hint/hint';

function DeadlineFieldControl({ data, handleChange, path, enabled, label }: ControlProps) {
  const isRunShown = useIsRunShown();
  const nodeId = useSingleSelectedElement()?.node?.id;
  const expiredPort = deadlinePortOf(data);
  const expiredWired = useStore(
    (state) =>
      expiredPort !== undefined &&
      state.edges.some((edge) => edge.source === nodeId && edge.sourceHandle === expiredPort),
  );

  if (!isPlainObject(data) || isRunShown) {
    return null;
  }

  // Clearing leaves an edge drawn from the Expired handle, as turning Reject off does
  // (follow-up: decision-reject-edge-cleanup).
  return (
    <Accordion label={label}>
      <PeriodInput
        label="Expires after"
        stored={deadlineAfterOf(data)}
        disabled={!enabled}
        onCommit={(after) => handleChange(path, withDeadlineAfter(data, after))}
      />
      {expiredPort !== undefined && !expiredWired && (
        <div data-deadline-unwired>
          <Hint variant="warning" live>
            &quot;Expired&quot; has no path yet, so a run whose deadline passes ends as incomplete.
          </Hint>
        </div>
      )}
    </Accordion>
  );
}

export const deadlineFieldRenderer: JsonFormsRendererExtension = {
  tester: rankWith(5, uiTypeIs('DeadlineField')),
  renderer: withJsonFormsControlProps(DeadlineFieldControl),
};
