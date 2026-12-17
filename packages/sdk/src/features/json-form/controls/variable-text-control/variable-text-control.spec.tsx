import { JsonForms } from '@jsonforms/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { pickVariableAt } from '../../../variables/components/variable-text/variable-text.test-utils';
import { variableTextAreaControlRenderer } from '../variable-text-area-control/variable-text-area-control';
import { variableTextControlRenderer } from './variable-text-control';

vi.mock('../../../properties-bar/use-single-selected-element', () => ({ useSingleSelectedElement: () => null }));
vi.mock('../../../variables/hooks/use-node-variables', () => ({
  useNodeVariables: () => ({
    suggestionGroups: [{ suggestions: [{ id: 'nodes.a.out', display: 'out', label: 'out', type: 'string' }] }],
    totalVariables: 1,
    variablesKey: 'vars',
  }),
}));

type JsonFormsProps = ComponentProps<typeof JsonForms>;
type Renderer = JsonFormsProps['renderers'][number];
type Middleware = NonNullable<JsonFormsProps['middleware']>;

// JsonForms debounces `onChange`; the middleware sees each change as it happens.
function renderField(renderer: Renderer, uischema: Record<string, unknown>, initial = '') {
  const form: { data?: unknown } = {};
  const track: Middleware = (state, action, reduce) => {
    const next = reduce(state, action);
    form.data = next.data;
    return next;
  };
  render(
    <JsonForms
      schema={{ type: 'object', properties: { field: { type: 'string' } } }}
      uischema={{ scope: '#/properties/field', ...uischema } as never}
      data={{ field: initial }}
      renderers={[renderer]}
      middleware={track}
    />,
  );
  return { input: screen.getByRole('combobox') as HTMLInputElement | HTMLTextAreaElement, form };
}

describe.each([
  ['VariableText', variableTextControlRenderer],
  ['VariableTextArea', variableTextAreaControlRenderer],
])('%s', (type, renderer) => {
  it.each(['', '   '])('stores no value for %j', (blank) => {
    const { input, form } = renderField(renderer, { type });

    fireEvent.change(input, { target: { value: blank } });
    fireEvent.blur(input);

    expect(form.data).toEqual({});
  });

  it('keeps text with content as written', () => {
    const { input, form } = renderField(renderer, { type });

    fireEvent.change(input, { target: { value: ' {{global.name}} ' } });
    fireEvent.blur(input);

    expect(form.data).toEqual({ field: ' {{global.name}} ' });
  });

  it.each([
    [undefined, '', 0, '{{nodes.a.out}} '],
    [undefined, 'id= &x=1', 4, 'id= {{nodes.a.out}} &x=1'],
    [false, '', 0, '{{nodes.a.out}}'],
    [false, 'id= &x=1', 4, 'id= {{nodes.a.out}}&x=1'],
  ])(
    'with spaceAfterVariable %s, picking a variable into "%s" at %i stores "%s"',
    async (spaceAfterVariable, initial, at, stored) => {
      const { input, form } = renderField(renderer, { type, spaceAfterVariable }, initial);

      await pickVariableAt(input, at);

      expect(form.data).toEqual({ field: stored });
    },
  );
});

function rowsVariable(input: HTMLElement) {
  return input.closest<HTMLElement>('div[data-multi-line]')?.style.getPropertyValue('--wb-variable-text-rows');
}

describe('VariableTextArea minRows', () => {
  it('sets the textarea rows and hands them to the CSS minimum height', () => {
    const { input } = renderField(variableTextAreaControlRenderer, { type: 'VariableTextArea', minRows: 4 });

    expect(input.getAttribute('rows')).toBe('4');
    expect(rowsVariable(input)).toBe('4');
  });

  it('leaves rows unset without minRows', () => {
    const { input } = renderField(variableTextAreaControlRenderer, { type: 'VariableTextArea' });

    expect(input.hasAttribute('rows')).toBe(false);
    expect(rowsVariable(input)).toBe('');
  });
});
