import { fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderField } from '../test-utils';
import { textControlRenderer } from './text-control';

function renderTextField(type: string) {
  return renderField({
    renderer: textControlRenderer,
    uischema: { type: 'Text' },
    field: { type },
    role: type === 'string' ? 'textbox' : 'spinbutton',
  });
}

describe('TextControl', () => {
  it.each(['number', 'integer'])('hands a %s field over as a number', (type) => {
    const { input, form } = renderTextField(type);

    fireEvent.change(input, { target: { value: '42' } });
    fireEvent.blur(input);

    expect(form.data).toEqual({ field: 42 });
  });

  it('hands a string field over as trimmed text', () => {
    const { input, form } = renderTextField('string');

    fireEvent.change(input, { target: { value: ' 42 ' } });
    fireEvent.blur(input);

    expect(form.data).toEqual({ field: '42' });
  });
});
