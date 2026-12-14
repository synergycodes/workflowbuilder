import { describe, expect, it, vi } from 'vitest';

import type { ComparisonOperator } from '../../constants';
import { getConditionErrors } from './conditions';

vi.mock('../../actions/get-single-variable-type-if-possible', () => ({
  getSingleVariableTypeIfPossible: (value: string | undefined) => (value === '{{global.day}}' ? 'date' : undefined),
}));

describe('getConditionErrors', () => {
  it.each([
    ['5', 'isContaining', true],
    ['text', 'isGreaterThan', true],
    ['{{global.day}}', 'isContaining', true],
    ['{{global.day}}', 'isBefore', false],
    ['text', 'isContaining', false],
    ['{{trigger.amount}}', 'isGreaterThan', false],
    ['5', undefined, true],
    ['text', undefined, false],
  ])('x %j with %s: operator error %s', (x, comparisonOperator, expected) => {
    const condition = { x, comparisonOperator: comparisonOperator as ComparisonOperator | undefined, y: '1' };

    expect(getConditionErrors(condition).comparisonOperator).toBe(expected);
  });
});
