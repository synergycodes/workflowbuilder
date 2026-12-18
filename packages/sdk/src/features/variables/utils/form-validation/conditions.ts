import type { VariableTypePrimitive } from '@workflow-builder/types/variables/variables';

import type { DynamicCondition } from '../../../../types/controls';
import { getIsStringNumber } from '../../../../utils/validation/get-is-string-number';
import { getSingleVariableTypeIfPossible } from '../../actions/get-single-variable-type-if-possible';
import { getStringVariableTypeIfPossible } from '../../actions/get-string-variable-type-if-possible';
import { comparisonOperatorsByPrimitiveType } from '../../constants';
import { getIsWrongTypeButAcceptable } from '../get-is-wrong-type-but-acceptable';
import { getVariableTypeIfPrimitive } from '../guards/get-variable-type-if-primitive';
import { getIsStringVariableReference } from '../keys/get-is-string-variable-reference';

export function conditionsToDependencies(conditions: DynamicCondition[]): string[] {
  return conditions.reduce((stack: string[], condition) => {
    if (condition.x.startsWith('{{') && !stack.includes(condition.x)) {
      stack.push(condition.x);
    }

    if (condition.y.startsWith('{{') && !stack.includes(condition.y)) {
      stack.push(condition.y);
    }

    return stack;
  }, []);
}

function getKnownTypeIfPossible(value: string | undefined): VariableTypePrimitive | undefined {
  if (getIsStringNumber(value)) {
    return 'number';
  }

  const singleType = getSingleVariableTypeIfPossible(value);
  if (singleType) {
    const primitive = getVariableTypeIfPrimitive(singleType);
    return primitive && Object.hasOwn(comparisonOperatorsByPrimitiveType, primitive) ? primitive : undefined;
  }

  return getIsStringVariableReference(value) ? undefined : 'string';
}

export type ConditionErrors = {
  [K in keyof DynamicCondition]: boolean;
};

export function getConditionErrors(condition: Partial<DynamicCondition>): ConditionErrors {
  const validity: ConditionErrors = {
    x: false,
    comparisonOperator: false,
    y: false,
    logicalOperator: false,
  };

  // The type of x defines the type of the entire condition.
  const xType = getStringVariableTypeIfPossible(condition.x);
  const yType = getStringVariableTypeIfPossible(condition.y);

  if (xType !== yType) {
    const isWrongTypeButAcceptable = getIsWrongTypeButAcceptable({
      expectedType: xType,
      value: condition.y,
    });

    if (!isWrongTypeButAcceptable) {
      validity.y = true;
    }
  }

  const xKnownType = getKnownTypeIfPossible(condition.x);

  if (xKnownType) {
    const { comparisonOperator } = condition;
    const doesOperatorFit =
      !!comparisonOperator && comparisonOperatorsByPrimitiveType[xKnownType].includes(comparisonOperator);

    if (!doesOperatorFit) {
      validity.comparisonOperator = true;
    }
  }

  return validity;
}
