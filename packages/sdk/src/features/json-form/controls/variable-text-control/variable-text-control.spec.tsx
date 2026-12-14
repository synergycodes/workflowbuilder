import { JsonForms } from '@jsonforms/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { workflowBuilderValidator } from '../../../../utils/validation/workflow-builder-validator/workflow-builder-validator';
import { variableTextAreaControlRenderer } from '../variable-text-area-control/variable-text-area-control';
import { variableTextControlRenderer } from './variable-text-control';

vi.mock('../../../../features/variables/components/variable-text/variable-text', () => ({
  VariableText: ({
    value,
    onChange,
    onBlur,
  }: {
    value: string;
    onChange: (value: string) => void;
    onBlur: (value: string) => void;
  }) => (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={(event) => onBlur(event.target.value)}
    />
  ),
}));

type Middleware = NonNullable<ComponentProps<typeof JsonForms>['middleware']>;

const controls = [
  ['VariableText', variableTextControlRenderer],
  ['VariableTextArea', variableTextAreaControlRenderer],
] as const;

function renderField(type: string, renderer: (typeof controls)[number][1]) {
  const form: { data?: unknown } = {};
  const track: Middleware = (state, action, reduce) => {
    const next = reduce(state, action);
    form.data = next.data;
    return next;
  };
  render(
    <JsonForms
      schema={{ type: 'object', properties: { field: { type: 'string' } } }}
      uischema={{ type, scope: '#/properties/field' } as never}
      data={{}}
      renderers={[renderer]}
      ajv={workflowBuilderValidator}
      middleware={track}
    />,
  );
  return { textbox: screen.getByRole('textbox'), form };
}

describe.each(controls)('%s control', (type, renderer) => {
  it.each(['', '   '])('stores no value for %j', (blank) => {
    const { textbox, form } = renderField(type, renderer);

    fireEvent.change(textbox, { target: { value: blank } });
    fireEvent.blur(textbox);

    expect(form.data).toEqual({});
  });

  it('keeps text with content as written', () => {
    const { textbox, form } = renderField(type, renderer);

    fireEvent.change(textbox, { target: { value: ' {{global.name}} ' } });
    fireEvent.blur(textbox);

    expect(form.data).toEqual({ field: ' {{global.name}} ' });
  });
});
