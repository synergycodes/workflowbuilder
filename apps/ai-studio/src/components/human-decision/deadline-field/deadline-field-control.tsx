import { rankWith, uiTypeIs, withJsonFormsControlProps } from '@workflowbuilder/sdk';
import type { ControlProps, JsonFormsRendererExtension } from '@workflowbuilder/sdk';
import { Accordion, Input } from '@workflowbuilder/ui';
import { useEffect, useState } from 'react';

import { isDeadlineAfter } from '@workflow-builder/execution-core';

import { useIsRunShown } from '../../../hooks/use-is-run-shown';
import { deadlineAfterOf, withDeadlineAfter } from '../../../utils/human-decision/deadline';
import { isPlainObject } from '../../../utils/is-plain-object';

// A run from the canvas sends only the trigger's Input, so the placeholder offers no template reference.
export const EXPIRES_AFTER_PLACEHOLDER = 'For example 3d or 90m';

const REFUSED_HELP = 'A number above zero with ms, s, m, h or d, or one {{…}} reference followed by its unit';

function DeadlineFieldControl({ data, handleChange, path, enabled, label }: ControlProps) {
  const isRunShown = useIsRunShown();
  const stored = deadlineAfterOf(data);
  const [typed, setTyped] = useState(stored);

  useEffect(() => {
    setTyped(stored);
  }, [stored]);

  if (!isPlainObject(data) || isRunShown) {
    return null;
  }

  const after = typed.trim();
  const isRefused = after !== '' && !isDeadlineAfter(after);
  // Clearing leaves an edge drawn from the Expired handle, as turning Reject off does
  // (follow-up: decision-reject-edge-cleanup).
  const commit = () => {
    setTyped(after);
    if (after !== stored) handleChange(path, withDeadlineAfter(data, after));
  };

  return (
    <Accordion label={label}>
      <Input
        label="Expires after"
        placeholder={EXPIRES_AFTER_PLACEHOLDER}
        value={typed}
        disabled={!enabled}
        state={isRefused ? 'critical' : 'default'}
        helperText={isRefused ? REFUSED_HELP : undefined}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
      />
    </Accordion>
  );
}

export const deadlineFieldRenderer: JsonFormsRendererExtension = {
  tester: rankWith(5, uiTypeIs('DeadlineField')),
  renderer: withJsonFormsControlProps(DeadlineFieldControl),
};
