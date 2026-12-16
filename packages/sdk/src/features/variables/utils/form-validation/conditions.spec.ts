import { describe, expect, it, vi } from 'vitest';

import type { ComparisonOperator } from '../../constants';
import { getConditionErrors } from './conditions';

const typesByReference: Record<string, string> = {
  '{{global.day}}': 'date',
  '{{global.at}}': 'datetime',
  '{{global.clock}}': 'time',
  '{{global.legacy}}': 'integer',
};

vi.mock('../../actions/get-single-variable-type-if-possible', () => ({
  getSingleVariableTypeIfPossible: (value: string | undefined) => (value ? typesByReference[value] : undefined),
}));

describe('getConditionErrors', () => {
  it.each([
    ['5', 'isContaining', true],
    ['text', 'isGreaterThan', true],
    ['{{global.day}}', 'isContaining', true],
    ['{{global.day}}', 'isBefore', false],
    ['{{global.at}}', 'isBefore', false],
    ['{{global.at}}', 'isContaining', true],
    ['{{global.clock}}', 'isBefore', false],
    ['{{global.clock}}', 'isContaining', true],
    ['text', 'isContaining', false],
    ['{{trigger.amount}}', 'isGreaterThan', false],
    ['5', undefined, true],
    ['text', undefined, true],
    ['text', null, true],
    ['text', '', true],
    ['5', null, true],
  ])('x %j with %j: operator error %s', (x, comparisonOperator, expected) => {
    const condition = { x, comparisonOperator: comparisonOperator as ComparisonOperator | undefined, y: '1' };

    expect(getConditionErrors(condition).comparisonOperator).toBe(expected);
  });

  it('a variable whose type is outside the operator table counts as unknown', () => {
    const condition = { x: '{{global.legacy}}', comparisonOperator: 'isEqual' as ComparisonOperator, y: '1' };

    expect(() => getConditionErrors(condition)).not.toThrow();
    expect(getConditionErrors(condition).comparisonOperator).toBe(false);
  });
});
