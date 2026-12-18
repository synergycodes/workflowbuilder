import { act, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { DynamicCondition } from '../../../../../types/controls';
import '../../../../i18n/index';
import { ConditionsFormField } from './conditions-form-field';

vi.mock('../../../../../icon/icon', () => ({ Icon: () => null }));
vi.mock('../../../../../features/variables/components/variable-text/variable-text', () => ({
  VariableText: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="left operand" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock(
  '../../../../../features/variables/components/dynamic-typed-variable-or-input/dynamic-typed-variable-or-input',
  () => ({ DynamicTypedVariableOrInput: () => null }),
);

function EditableCondition({ initial }: { initial: Partial<DynamicCondition> }) {
  const [condition, setCondition] = useState(initial);
  return (
    <>
      <ConditionsFormField condition={condition} onChange={setCondition} onRemove={() => {}} suggestionGroups={[]} />
      <output>{String(condition.comparisonOperator)}</output>
    </>
  );
}

function press(element: HTMLElement) {
  act(() => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
    element.click();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('keeps the equality operator it sets when the left operand changes type', async () => {
  const view = render(<EditableCondition initial={{ x: 'text', comparisonOperator: 'isContaining', y: 'value' }} />);
  // Base UI compares the selected operator against its options only once the trigger was focused.
  act(() => view.getByRole('combobox').focus());
  await act(() => vi.advanceTimersByTimeAsync(100));

  fireEvent.change(view.getByLabelText('left operand'), { target: { value: '5' } });
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(view.container.querySelector('output')!.textContent).toBe('isEqual');
});

const operatorDoesNotFit = "This operator does not fit the variable's type. Pick another one.";
const fieldProps = { onChange: () => {}, onRemove: () => {}, suggestionGroups: [] };

it('shows a saved operator that does not fit the type, with a message', async () => {
  const view = render(
    <ConditionsFormField {...fieldProps} condition={{ x: '5', comparisonOperator: 'isContaining', y: '7' }} />,
  );
  act(() => view.getByRole('combobox').focus());
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(view.getByRole('combobox').textContent).toContain('contains');
  expect(view.getByText(operatorDoesNotFit)).toBeTruthy();
});

it('drops the message once the operator fits', async () => {
  const view = render(
    <ConditionsFormField {...fieldProps} condition={{ x: '5', comparisonOperator: 'isContaining', y: '7' }} />,
  );

  view.rerender(<ConditionsFormField {...fieldProps} condition={{ x: '5', comparisonOperator: 'isEqual', y: '7' }} />);
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(view.queryByText(operatorDoesNotFit)).toBeNull();
});

it.each([
  ['a number', '5', 'isContaining'],
  ['a reference whose type is unknown', '{{trigger.amount}}', 'isGreaterThan'],
] as const)(
  'keeps the operator picked in place of a saved one the list does not offer, for %s',
  async (_, x, comparisonOperator) => {
    const view = render(<EditableCondition initial={{ x, comparisonOperator, y: '7' }} />);
    act(() => view.getByRole('combobox').focus());
    await act(() => vi.advanceTimersByTimeAsync(100));

    press(view.getByRole('combobox'));
    await act(() => vi.advanceTimersByTimeAsync(100));
    press(view.getByRole('option', { name: 'is equal to' }));
    await act(() => vi.advanceTimersByTimeAsync(100));

    expect(view.container.querySelector('output')!.textContent).toBe('isEqual');
  },
);

it('keeps focus on the operator picked in place of a saved one the list does not offer', async () => {
  const view = render(<EditableCondition initial={{ x: '5', comparisonOperator: 'isContaining', y: '7' }} />);
  act(() => view.getByRole('combobox').focus());
  await act(() => vi.advanceTimersByTimeAsync(100));

  press(view.getByRole('combobox'));
  await act(() => vi.advanceTimersByTimeAsync(100));
  press(view.getByRole('option', { name: 'is equal to' }));
  await act(() => vi.advanceTimersByTimeAsync(300));

  expect(document.activeElement).toBe(view.getByRole('combobox'));
});

it('announces the message with the operator it is about', () => {
  const view = render(
    <ConditionsFormField {...fieldProps} condition={{ x: '5', comparisonOperator: 'isContaining', y: '7' }} />,
  );

  const describedBy = view.getByRole('combobox').getAttribute('aria-describedby') ?? '';
  expect(describedBy.split(' ').filter(Boolean)).toContain(view.getByText(operatorDoesNotFit).id || 'no id');
});

const operatorMissing = 'Pick an operator.';

it('a saved condition with no operator on a known type shows the missing-operator message', () => {
  const view = render(<ConditionsFormField {...fieldProps} condition={{ x: 'text', y: 'value' }} />);

  const combobox = view.getByRole('combobox');
  const message = view.getByText(operatorMissing);
  expect(combobox.getAttribute('aria-invalid')).toBe('true');
  expect((combobox.getAttribute('aria-describedby') ?? '').split(' ')).toContain(message.id || 'no id');
});

it('a variable of unknown type gets no operator message', () => {
  const view = render(<ConditionsFormField {...fieldProps} condition={{ x: '{{trigger.amount}}', y: '7' }} />);

  expect(view.queryByText(operatorMissing)).toBeNull();
  expect(view.queryByText(operatorDoesNotFit)).toBeNull();
});

it('a saved unfit operator leaves the options once the type changes to one it fits', async () => {
  const view = render(<EditableCondition initial={{ x: 'text', comparisonOperator: 'isGreaterThan', y: 'value' }} />);
  act(() => view.getByRole('combobox').focus());
  await act(() => vi.advanceTimersByTimeAsync(100));

  fireEvent.change(view.getByLabelText('left operand'), { target: { value: '5' } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  press(view.getByRole('combobox'));
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(view.getAllByRole('option', { name: 'is greater than' })).toHaveLength(1);
});
