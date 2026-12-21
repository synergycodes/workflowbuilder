import { Select as SelectBase } from '@base-ui/react/select';
import { usePortalContainer } from '@ui/shared/portal-container/portal-container';
import clsx from 'clsx';
import { type ReactNode, type SyntheticEvent, useRef } from 'react';

import selectButtonStyles from './select-button/select-button.module.css';
import style from './select.module.css';
import inputHeightStyles from '@ui/shared/styles/field-control-height.module.css';
import fieldControlSizeStyles from '@ui/shared/styles/field-control-size.module.css';
import inputFontStyles from '@ui/shared/styles/input-font-size.module.css';
import listBoxStyles from '@ui/shared/styles/list-box.module.css';

import { Field } from '../../shared/components/field/field';
import type { FieldState } from '../../shared/types/field';
import type { ItemSize } from '../../shared/types/item-size';
import { Separator } from '../separator/separator';
import { SelectButton } from './select-button/select-button';
import { SelectOption } from './select-option/select-option';
import { SelectValue } from './select-value/select-value';
import type { SelectItem, SelectValueType } from './types';

export type SelectBaseProps = {
  /**
   * Custom class name for the component.
   */
  className?: string;
  /**
   * Size of the select input
   * @default 'm'
   */
  size?: ItemSize;
  /**
   * Placeholder text for the select input
   */
  placeholder?: string;
  /**
   * List of items to display in the select dropdown
   */
  items: SelectItem[];
  /**
   * The controlled value of the select.
   */
  value?: SelectValueType;
  /**
   * The default value of the select when uncontrolled.
   */
  defaultValue?: SelectValueType;
  /**
   * Callback fired when the value of the select changes.
   */
  onValueChange?: (value: SelectValueType, event: SyntheticEvent | Event | null) => void;
  /**
   * Whether the select is disabled.
   */
  disabled?: boolean;
  /**
   * Identifies the field when a form is submitted.
   */
  name?: string;
  /**
   * Whether the user must choose a value before submitting a form. Also adds the required marker next to the label.
   */
  required?: boolean;
  /**
   * Label rendered above the control and linked to it.
   */
  label?: ReactNode;
  /**
   * Message rendered under the control and announced with it.
   */
  helperText?: ReactNode;
  /**
   * Visual state of the control.
   * @default 'default'
   */
  state?: FieldState;
  /**
   * Identifies the control; a generated id is used when omitted.
   */
  id?: string;
};

/**
 * Component for displaying a select dropdown with customizable size, placeholder, and item list
 */
export function Select({
  className,
  size = 'm',
  items,
  placeholder,
  value,
  defaultValue,
  onValueChange,
  disabled,
  name,
  required,
  label,
  helperText,
  state = 'default',
  id,
}: SelectBaseProps) {
  const uncontrolledValue = useRef(defaultValue);
  const triggerClassName = clsx(
    selectButtonStyles['container'],
    {
      [selectButtonStyles['container--error']]: state === 'critical',
    },
    inputFontStyles[size],
    inputHeightStyles[size],
    fieldControlSizeStyles[size],
    className,
  );

  const portalContainer = usePortalContainer();

  return (
    <Field id={id} label={label} helperText={helperText} required={required} state={state} disabled={disabled}>
      {({ controlId, describedBy, required: isFieldRequired }) => (
        <div className={style['container']}>
          <SelectBase.Root
            value={value}
            defaultValue={defaultValue}
            disabled={disabled}
            name={name}
            required={required}
            readOnly={state === 'read-only'}
            onOpenChange={(nextOpen, eventDetails) => {
              if (nextOpen && state === 'read-only') eventDetails.cancel();
            }}
            onValueChange={(nextValue, eventDetails) => {
              // Base UI reports a click on the selected item as a change.
              const currentValue = value === undefined ? uncontrolledValue.current : value;
              if (nextValue === currentValue) return;
              uncontrolledValue.current = nextValue as SelectValueType;
              onValueChange?.(nextValue as SelectValueType, eventDetails.event ?? null);
            }}
          >
            <SelectBase.Trigger
              id={controlId}
              aria-describedby={describedBy}
              aria-required={isFieldRequired}
              aria-invalid={state === 'critical' || undefined}
              className={triggerClassName}
              render={<SelectButton />}
            >
              <SelectBase.Value>
                {(currentValue) => (
                  <SelectValue value={currentValue as SelectValueType} items={items} placeholder={placeholder} />
                )}
              </SelectBase.Value>
            </SelectBase.Trigger>
            <SelectBase.Portal container={portalContainer}>
              <SelectBase.Positioner
                className={clsx(listBoxStyles['popup'], style['popup'])}
                alignItemWithTrigger={false}
              >
                <SelectBase.Popup className={listBoxStyles['list-box']}>
                  {items.map((item, index) =>
                    item.type === 'separator' ? (
                      <Separator key={index} />
                    ) : (
                      <SelectOption key={item.value} {...item} size={size} />
                    ),
                  )}
                </SelectBase.Popup>
              </SelectBase.Positioner>
            </SelectBase.Portal>
          </SelectBase.Root>
        </div>
      )}
    </Field>
  );
}
