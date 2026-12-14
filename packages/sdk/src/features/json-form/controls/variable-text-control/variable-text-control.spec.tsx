import { JsonForms } from '@jsonforms/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { workflowBuilderValidator } from '../../../../utils/validation/workflow-builder-validator/workflow-builder-validator';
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

type Middleware = NonNullable<ComponentProps<typeof JsonForms>['middleware']>;

const controls = [
  ['VariableText', variableTextControlRenderer],
  ['VariableTextArea', variableTextAreaControlRenderer],
] as const;

function renderControl(type: string, renderer: (typeof controls)[number][1]) {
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
  return { input: screen.getByRole('combobox'), form };
}

describe.each(controls)('%s control', (type, renderer) => {
  it.each(['', '   '])('stores no value for %j', (blank) => {
    const { input, form } = renderControl(type, renderer);

    fireEvent.change(input, { target: { value: blank } });
    fireEvent.blur(input);

    expect(form.data).toEqual({});
  });

  it('keeps text with content as written', () => {
    const { input, form } = renderControl(type, renderer);

    fireEvent.change(input, { target: { value: ' {{global.name}} ' } });
    fireEvent.blur(input);

    expect(form.data).toEqual({ field: ' {{global.name}} ' });
  });
});

function renderField(initial: string, spaceAfterVariable?: boolean) {
  const form: { data?: unknown } = {};
  const track: Middleware = (state, action, reduce) => {
    const next = reduce(state, action);
    form.data = next.data;
    return next;
  };
  render(
    <JsonForms
      schema={{ type: 'object', properties: { field: { type: 'string' } } }}
      uischema={{ type: 'VariableText', scope: '#/properties/field', spaceAfterVariable } as never}
      data={{ field: initial }}
      renderers={[variableTextControlRenderer]}
      middleware={track}
    />,
  );
  return { input: screen.getByRole('combobox') as HTMLInputElement, form };
}

function typeAt(input: HTMLInputElement, text: string, position: number) {
  input.setSelectionRange(position, position);
  fireEvent.select(input);

  const value = input.value.slice(0, position) + text + input.value.slice(position);
  const caret = position + text.length;
  fireEvent.change(input, { target: { value, selectionStart: caret, selectionEnd: caret } });
}

async function pickVariableAt(input: HTMLInputElement, position: number) {
  act(() => input.focus());
  typeAt(input, '{{', position);
  const option = await screen.findByRole('option');
  act(() => {
    fireEvent.mouseDown(option);
    fireEvent.click(option);
  });
  fireEvent.blur(input);
}

describe('VariableTextControl', () => {
  it.each([
    [undefined, '', 0, '{{nodes.a.out}} '],
    [undefined, 'id= &x=1', 4, 'id= {{nodes.a.out}} &x=1'],
    [false, '', 0, '{{nodes.a.out}}'],
    [false, 'id= &x=1', 4, 'id= {{nodes.a.out}}&x=1'],
  ])(
    'with spaceAfterVariable %s, picking a variable into "%s" at %i stores "%s"',
    async (option, initial, at, stored) => {
      const { input, form } = renderField(initial, option);

      await pickVariableAt(input, at);

      expect(form.data).toEqual({ field: stored });
    },
  );
});
