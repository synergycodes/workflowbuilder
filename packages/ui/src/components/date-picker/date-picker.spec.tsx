import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DatePicker } from './date-picker';
import type { DatePickerProps } from './types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function trigger(props: Partial<DatePickerProps>) {
  act(() => root.render(<DatePicker {...props} />));
  return container.querySelector('button')!;
}

describe('DatePicker trigger state', () => {
  it.each([
    [{}, 'default', false],
    [{ state: 'critical' as const }, 'critical', true],
    [{ state: 'read-only' as const }, 'read-only', false],
    [{ readOnly: true }, 'read-only', false],
  ])('%o sets data-state %s, error border: %s', (props, dataState, hasError) => {
    const button = trigger(props);
    expect(button.dataset['state']).toBe(dataState);
    expect(/container--error/.test(button.className)).toBe(hasError);
  });
});

describe('DatePicker read-only', () => {
  it.each([{ readOnly: true }, { state: 'read-only' as const }])('%o does not open the calendar', (props) => {
    const button = trigger({ defaultValue: new Date(2026, 10, 10), ...props });

    act(() => button.click());

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(button.getAttribute('aria-readonly')).toBe('true');
  });
});

describe('DatePicker required', () => {
  it('marks the label and the trigger', () => {
    const button = trigger({ label: 'Due date', required: true });

    expect(container.querySelector('label')?.textContent).toBe('Due date*');
    expect(button.getAttribute('aria-required')).toBe('true');
  });

  it('leaves both unmarked without required', () => {
    const button = trigger({ label: 'Due date' });

    expect(container.querySelector('label')?.textContent).toBe('Due date');
    expect(button.hasAttribute('aria-required')).toBe(false);
  });
});

it('reports the picked date through onValueChange', () => {
  const onValueChange = vi.fn();
  const button = trigger({ defaultValue: new Date(2026, 10, 10), onValueChange });

  act(() => button.click());
  const day = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (candidate) => candidate.textContent === '12',
  )!;
  act(() => day.click());

  expect(onValueChange).toHaveBeenCalledOnce();
  expect(onValueChange.mock.calls[0]?.[0]).toEqual(new Date(2026, 10, 12));
});

// The 4.0 upgrade guide has users re-pick a stored date to rewrite it in the new format.
it('reports the selected date again when it is picked again', () => {
  const onValueChange = vi.fn();
  const button = trigger({ defaultValue: new Date(2026, 10, 10), onValueChange });

  act(() => button.click());
  const day = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (candidate) => candidate.textContent === '10',
  )!;
  act(() => day.click());

  expect(onValueChange).toHaveBeenCalledOnce();
  expect(onValueChange.mock.calls[0]?.[0]).toEqual(new Date(2026, 10, 10));
});
