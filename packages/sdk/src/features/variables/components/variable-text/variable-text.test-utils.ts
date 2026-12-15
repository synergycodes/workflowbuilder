import { act, fireEvent, screen } from '@testing-library/react';

type Field = HTMLInputElement | HTMLTextAreaElement;

export function typeAt(field: Field, text: string, position: number) {
  field.setSelectionRange(position, position);
  fireEvent.select(field);

  const value = field.value.slice(0, position) + text + field.value.slice(position);
  const caret = position + text.length;
  fireEvent.change(field, { target: { value, selectionStart: caret, selectionEnd: caret } });
}

export async function pickVariableAt(field: Field, position: number) {
  act(() => field.focus());
  typeAt(field, '{{', position);
  const option = await screen.findByRole('option');
  act(() => {
    fireEvent.mouseDown(option);
    fireEvent.click(option);
  });
  fireEvent.blur(field);
}
