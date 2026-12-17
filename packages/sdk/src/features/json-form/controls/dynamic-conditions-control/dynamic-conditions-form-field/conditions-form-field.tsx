import dotsSixVerticalIcon from '@iconify-icons/ph/dots-six-vertical';
import xIcon from '@iconify-icons/ph/x';
import { NavButton, SegmentPicker, Select } from '@workflowbuilder/ui';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { VariableTypePrimitive } from '@workflow-builder/types/variables/variables';

import styles from './conditions-form-field.module.css';

import { DynamicTypedVariableOrInput } from '../../../../../features/variables/components/dynamic-typed-variable-or-input/dynamic-typed-variable-or-input';
import { VariableText } from '../../../../../features/variables/components/variable-text/variable-text';
import type { VariableSuggestionGroup } from '../../../../../features/variables/components/variable-text/variable-text.types';
import {
  type ComparisonOperator,
  LOGICAL_OPERATOR,
  comparisonOperatorsByPrimitiveType,
} from '../../../../../features/variables/constants';
import { Icon } from '../../../../../icon/icon';
import { useStore } from '../../../../../store/store';
import type { DynamicCondition } from '../../../../../types/controls';
import { getStringVariableTypeIfPossible } from '../../../../variables/actions/get-string-variable-type-if-possible';
import { filterSuggestionGroupsByType } from '../../../../variables/utils/filter-suggestion-groups-by-type';
import { type ConditionErrors, getConditionErrors } from '../../../../variables/utils/form-validation/conditions';

type ConditionsFormFieldProps = {
  condition: Partial<DynamicCondition>;
  onRemove: () => void;
  onChange: (condition: DynamicCondition) => void;
  shouldShowOperator?: boolean;
  shouldShowValidation?: boolean;
  suggestionGroups: VariableSuggestionGroup[];
};

const getTypeOptions = (
  value?: string,
): {
  xType: VariableTypePrimitive;
  comparisonsOperators: ComparisonOperator[];
} => {
  const xType = getStringVariableTypeIfPossible(value);
  const comparisonsOperators: ComparisonOperator[] = comparisonOperatorsByPrimitiveType[xType] || [];

  return {
    xType,
    comparisonsOperators,
  };
};

export function ConditionsFormField(props: ConditionsFormFieldProps) {
  const isReadOnly = useStore((store) => store.isReadOnly);
  const { condition, onChange, onRemove, shouldShowOperator = false, shouldShowValidation, suggestionGroups } = props;
  const [{ xType, comparisonsOperators }, setTypeOptions] = useState(getTypeOptions(condition.x));
  const [unofferedOperator, setUnofferedOperator] = useState(() =>
    condition.comparisonOperator && !comparisonsOperators.includes(condition.comparisonOperator)
      ? condition.comparisonOperator
      : undefined,
  );
  const suggestionGroupsForType = useMemo(
    () => filterSuggestionGroupsByType(suggestionGroups, [xType]),
    [suggestionGroups, xType],
  );

  const { t } = useTranslation();

  function handleChange(field: keyof DynamicCondition, value: unknown) {
    const didTypeChange = field === 'x' && xType !== getTypeOptions(value as string).xType;

    onChange({
      ...condition,
      [field]: value,
      ...(didTypeChange ? { comparisonOperator: 'isEqual', y: '' } : undefined),
    } as DynamicCondition);

    if (didTypeChange) {
      setTypeOptions(getTypeOptions(value as string));
      setUnofferedOperator(undefined);
    }
  }

  const conditionErrors = useMemo(() => getConditionErrors(condition), [condition]);
  const errors: Partial<ConditionErrors> = shouldShowValidation ? conditionErrors : {};

  const savedOperator = condition.comparisonOperator;
  const isOperatorMissing = conditionErrors.comparisonOperator && !savedOperator;
  const isSavedOperatorUnfit =
    conditionErrors.comparisonOperator && !!savedOperator && !comparisonsOperators.includes(savedOperator);
  const operatorMessage =
    isOperatorMissing || isSavedOperatorUnfit
      ? t(isOperatorMissing ? 'conditions.operatorMissing' : 'conditions.operatorDoesNotFitType')
      : undefined;
  const operators = unofferedOperator ? [...comparisonsOperators, unofferedOperator] : comparisonsOperators;

  return (
    <>
      {shouldShowOperator && (
        <div className={styles['segment-picker-container']}>
          <SegmentPicker
            className={styles['segment-picker']}
            size="xxs"
            value={condition.logicalOperator || LOGICAL_OPERATOR.AND}
            onValueChange={(value) => handleChange('logicalOperator', value)}
          >
            <SegmentPicker.Item value={LOGICAL_OPERATOR.AND}>{t('conditions.compare.all')}</SegmentPicker.Item>
            <SegmentPicker.Item value={LOGICAL_OPERATOR.OR}>{t('conditions.compare.one')}</SegmentPicker.Item>
          </SegmentPicker>
        </div>
      )}
      <div
        className={clsx(styles['container'], {
          [styles['container-error']]: shouldShowValidation && (!condition.x || !condition.y),
        })}
      >
        <NavButton onClick={() => {}} tooltip={t('tooltips.menu')} prefixIcon={<Icon icon={dotsSixVerticalIcon} />} />
        <div className={styles['inputs-container']}>
          <VariableText
            className={styles['input']}
            value={condition.x || ''}
            onChange={(value) => handleChange('x', value)}
            variant="text"
            suggestionGroups={suggestionGroups}
            hasError={shouldShowValidation && errors.x}
            mentionsInputProps={{ placeholder: t('variables.placeholderForStringOrVariable'), disabled: isReadOnly }}
            mentionProps={{ appendSpaceOnAdd: false }}
          />
          <Select
            // Base UI resets a value it held before its options changed, so each
            // set of options gets its own Select. See json-form/form-per-node.decision-log.md.
            key={xType}
            className={styles['input']}
            value={condition.comparisonOperator}
            items={operators.map((operator) => ({
              label: t(`conditions.compare.${operator}`) as string,
              value: operator,
            }))}
            onValueChange={(value) => handleChange('comparisonOperator', value)}
            state={errors.comparisonOperator || operatorMessage ? 'critical' : 'default'}
            helperText={operatorMessage}
            disabled={isReadOnly}
          />
          <DynamicTypedVariableOrInput
            className={styles['input']}
            onChange={(value) => handleChange('y', value)}
            value={condition.y}
            isError={shouldShowValidation && errors.y}
            type={xType}
            suggestionGroupsForType={suggestionGroupsForType}
            isDisabled={isReadOnly}
          />
        </div>
        <NavButton
          onClick={onRemove}
          tooltip={t('common.remove')}
          prefixIcon={<Icon icon={xIcon} />}
          disabled={isReadOnly}
        />
      </div>
    </>
  );
}
