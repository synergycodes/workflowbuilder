import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { VariableText } from './variable-text';
import type { VariableSuggestionGroup } from './variable-text.types';

const suggestionGroups: VariableSuggestionGroup[] = [
  { suggestions: [{ id: 'nodes.a.b', display: 'B', label: 'B', type: 'string' }] },
];

function ControlledVariableText({
  initialValue,
  onChange,
}: {
  initialValue: string;
  onChange: (value: string) => void;
}) {
  const [value, setValue] = useState(initialValue);

  return (
    <VariableText
      variant="text-area"
      value={value}
      suggestionGroups={suggestionGroups}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

function typeAt(textarea: HTMLTextAreaElement, text: string, position: number) {
  textarea.setSelectionRange(position, position);
  fireEvent.select(textarea);

  const value = textarea.value.slice(0, position) + text + textarea.value.slice(position);
  const caret = position + text.length;
  fireEvent.change(textarea, { target: { value, selectionStart: caret, selectionEnd: caret } });
}

describe('VariableText', () => {
  it.each([
    [0, '{{Hi {{nodes.a.b}} end'],
    [3, 'Hi {{{{nodes.a.b}} end'],
  ])('keeps {{ typed at %i separate from the variable and opens the picker', async (position, expected) => {
    const onChange = vi.fn();
    render(<ControlledVariableText initialValue="Hi {{nodes.a.b}} end" onChange={onChange} />);
    const textarea = screen.getByRole('combobox') as HTMLTextAreaElement;
    act(() => textarea.focus());

    typeAt(textarea, '{', position);
    typeAt(textarea, '{', position + 1);

    expect(onChange).toHaveBeenLastCalledWith(expected);
    expect(textarea.selectionStart).toBe(position + 2);
    const option = await screen.findByRole('option');
    expect(option.textContent).toBe('B');
  });
});
