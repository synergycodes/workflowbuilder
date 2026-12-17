import type { ControlElement, ControlProps as JsonFormsControlProps } from '@jsonforms/core';
import type { InputProps, TextAreaProps } from '@workflowbuilder/ui';

import type { VariableType } from '@workflow-builder/types/variables/variables';

import type { ComparisonOperator, LogicalOperator } from '../features/variables/constants';
import type { FieldSchema } from '../node/node-schema';
import type { UISchemaRule } from './rules';
import type { UISchemaControlElement } from './uischema';
import type { Override } from './utils';

export type WBControlProps<D, T extends UISchemaControlElement> = Override<
  BaseControlProps,
  {
    data: D;
    uischema: T;
    schema: FieldSchema;
  }
>;

export type TextControlElement = Override<
  BaseControlElement,
  {
    type: 'Text';
  } & Pick<InputProps, 'placeholder'>
>;
export type TextControlProps = WBControlProps<string, TextControlElement>;

export type SwitchControlElement = Override<
  BaseControlElement,
  {
    type: 'Switch';
  }
>;
export type SwitchControlProps = WBControlProps<boolean, SwitchControlElement>;

export type TextAreaControlElement = Override<
  BaseControlElement,
  {
    type: 'TextArea';
  } & Pick<TextAreaProps, 'placeholder' | 'minRows' | 'maxRows'>
>;
export type TextAreaControlProps = WBControlProps<string, TextAreaControlElement>;

/**
 * One row in a dynamic-conditions control — two operands (`x`, `y`), a
 * comparison ({@link ComparisonOperator}), and a logical operator that
 * joins this condition with the next (`'AND'` / `'OR'`).
 *
 * Operand strings can be literal values or `{{path}}` template
 * placeholders that resolve against upstream node outputs.
 *
 * @category Forms
 */
export type DynamicCondition = {
  x: string;
  comparisonOperator: ComparisonOperator;
  y: string;
  logicalOperator: LogicalOperator;
};

export type DecisionBranch = {
  id: string;
  sourceHandle: string;
  label: string;
  conditions: DynamicCondition[];
};

export type DynamicConditionsControlElement = Override<
  BaseControlElement,
  {
    type: 'DynamicConditions';
  }
>;

export type DynamicConditionsControlProps = WBControlProps<DynamicCondition[], DynamicConditionsControlElement>;

export type DecisionBranchesControlElement = Override<
  BaseControlElement,
  {
    type: 'DecisionBranches';
  }
>;

export type DecisionBranchesControlProps = WBControlProps<DecisionBranch[], DecisionBranchesControlElement>;

export type SelectControlElement = Override<
  BaseControlElement,
  {
    type: 'Select';
  }
>;
export type SelectControlProps = WBControlProps<string, SelectControlElement>;

export type DatePickerControlElement = Override<
  BaseControlElement,
  {
    type: 'DatePicker';
  }
>;
export type DatePickerControlProps = WBControlProps<Date, DatePickerControlElement>;

export type BaseControlProps = Override<
  JsonFormsControlProps,
  {
    uischema: UISchemaControlElement;
  }
>;

export type AiToolsControlElement = Override<
  BaseControlElement,
  {
    type: 'AiTools';
  }
>;

type VariableControlOptions = {
  variablesTypes?: VariableType[];
  /** Insert a space after a variable picked from the suggestions. Affects insertion only. Default: `true`. */
  spaceAfterVariable?: boolean;
};

export type VariableTextControlElement = Override<
  BaseControlElement,
  { type: 'VariableText' } & VariableControlOptions & Pick<InputProps, 'placeholder'>
>;
export type VariableTextControlProps = WBControlProps<string, VariableTextControlElement>;

export type VariableTextAreaControlElement = Override<
  BaseControlElement,
  {
    type: 'VariableTextArea';
    /** Rows the field shows before it scrolls. Unlike `TextArea`, the field does not grow with its content. */
    minRows?: number;
  } & VariableControlOptions &
    Pick<TextAreaProps, 'placeholder'>
>;
export type VariableTextAreaControlProps = WBControlProps<string, VariableTextAreaControlElement>;

export type MessageOnErrorControlElement = Override<
  BaseControlElement,
  {
    type: 'MessageOnError';
    // The text is optional; the message can be gathered from the error
    text?: string;
  }
>;
export type MessageOnErrorProps = WBControlProps<string, MessageOnErrorControlElement>;

export type BaseControlElement = Override<ControlElement, { rule?: UISchemaRule; disabled?: boolean }>;

// Re-exported for use in NodeDataProperties-based types

export { type NodeDataProperties } from './default-properties';
