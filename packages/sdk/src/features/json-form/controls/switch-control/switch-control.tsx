import { Switch } from '@workflowbuilder/ui';

import styles from './switch-control.module.css';

import type { SwitchControlProps } from '../../types/controls';
import { createControlRenderer } from '../../utils/rendering';
import { ControlWrapper } from '../control-wrapper/control-wrapper';

function SwitchControl(props: SwitchControlProps) {
  const { data, handleChange, path, enabled, uischema } = props;
  const isDisabled = !enabled || uischema.disabled === true;

  function onCheckedChange(checked: boolean) {
    handleChange(path, checked);
  }

  return (
    <ControlWrapper {...props}>
      {/* Base UI renders a hidden <input> beside the switch: one element keeps HorizontalLayout's :last-child rule on the switch. */}
      <div className={styles['switch']}>
        <Switch disabled={isDisabled} size="m" checked={data ?? false} onCheckedChange={onCheckedChange} />
      </div>
    </ControlWrapper>
  );
}

export const switchControlRenderer = createControlRenderer('Switch', SwitchControl);
