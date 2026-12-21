import { rankWith, uiTypeIs, withJsonFormsControlProps } from '@workflowbuilder/sdk';
import type { ControlProps, JsonFormsRendererExtension } from '@workflowbuilder/sdk';

import { PeriodInput } from '../period-input/period-input';

function DelayPeriodControl({ data, handleChange, path, enabled, label }: ControlProps) {
  return (
    <PeriodInput
      label={label}
      stored={typeof data === 'string' ? data : ''}
      disabled={!enabled}
      isRequired
      onCommit={(after) => handleChange(path, after)}
    />
  );
}

export const delayPeriodRenderer: JsonFormsRendererExtension = {
  tester: rankWith(5, uiTypeIs('DelayPeriod')),
  renderer: withJsonFormsControlProps(DelayPeriodControl),
};
