import { Input } from '@workflowbuilder/ui';
import { useEffect, useState } from 'react';

import { isDeadlineAfter } from '@workflow-builder/execution-core';

// A run from the canvas sends only the trigger's Input, so the placeholder offers no template reference.
export const PERIOD_PLACEHOLDER = 'For example 3d or 90m';

const REFUSED_HELP = 'A number above zero with ms, s, m, h or d, or one {{…}} reference followed by its unit';

type PeriodInputProps = {
  label: string;
  stored: string;
  disabled: boolean;
  /** Marks an empty value too, where publish refuses one. */
  isRequired?: boolean;
  onCommit: (after: string) => void;
};

/** A period in the shared grammar, kept locally while typed and handed over trimmed on blur, so one edit is one undo step. */
export function PeriodInput({ label, stored, disabled, isRequired = false, onCommit }: PeriodInputProps) {
  const [typed, setTyped] = useState(stored);

  useEffect(() => {
    setTyped(stored);
  }, [stored]);

  const after = typed.trim();
  const isRefused = (isRequired || after !== '') && !isDeadlineAfter(after);
  const commit = () => {
    setTyped(after);
    if (after !== stored) onCommit(after);
  };

  return (
    <Input
      label={label}
      placeholder={PERIOD_PLACEHOLDER}
      value={typed}
      disabled={disabled}
      state={isRefused ? 'critical' : 'default'}
      helperText={isRefused ? REFUSED_HELP : undefined}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={commit}
    />
  );
}
