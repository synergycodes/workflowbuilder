import { JsonForms } from '@jsonforms/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';

import { workflowBuilderValidator } from '../../../../utils/validation/workflow-builder-validator/workflow-builder-validator';
import { textAreaControlRenderer } from './text-area-control';

type Middleware = NonNullable<ComponentProps<typeof JsonForms>['middleware']>;

function renderField(data: object = {}) {
  const form: { data?: unknown } = {};
  const track: Middleware = (state, action, reduce) => {
    const next = reduce(state, action);
    form.data = next.data;
    return next;
  };
  render(
    <JsonForms
      schema={{ type: 'object', properties: { field: { type: 'string' } } }}
      uischema={{ type: 'TextArea', scope: '#/properties/field' } as never}
      data={data}
      renderers={[textAreaControlRenderer]}
      ajv={workflowBuilderValidator}
      middleware={track}
    />,
  );
  return { textbox: screen.getByRole('textbox'), form };
}

describe('TextAreaControl', () => {
  it.each(['', '   '])('stores %j left after typing as empty text', (blank) => {
    const { textbox, form } = renderField();

    fireEvent.change(textbox, { target: { value: 'x' } });
    fireEvent.change(textbox, { target: { value: blank } });
    fireEvent.blur(textbox);

    expect(form.data).toEqual({ field: '' });
  });

  it('stores nothing for a field left untouched', () => {
    const { textbox, form } = renderField();

    fireEvent.blur(textbox);

    expect(form.data).toEqual({});
  });

  it('a stored value that is not text survives a blur unchanged', () => {
    const { textbox, form } = renderField({ field: 5 });
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    globalThis.addEventListener('error', onError);

    fireEvent.blur(textbox);
    globalThis.removeEventListener('error', onError);

    expect(errors).toEqual([]);
    expect(form.data).toEqual({ field: 5 });
  });

  it('keeps text with content as written', () => {
    const { textbox, form } = renderField();

    fireEvent.change(textbox, { target: { value: ' note ' } });
    fireEvent.blur(textbox);

    expect(form.data).toEqual({ field: ' note ' });
  });
});
