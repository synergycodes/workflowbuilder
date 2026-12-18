import { fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { pickVariableAt } from '../../../variables/components/variable-text/variable-text.test-utils';
import { renderField } from '../test-utils';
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

type Renderer = Parameters<typeof renderField>[0]['renderer'];

function renderVariableField(renderer: Renderer, uischema: Record<string, unknown>, initial = '') {
  const { input, form } = renderField({ renderer, uischema, data: { field: initial }, role: 'combobox' });
  return { input: input as HTMLInputElement | HTMLTextAreaElement, form };
}

describe.each([
  ['VariableText', variableTextControlRenderer],
  ['VariableTextArea', variableTextAreaControlRenderer],
])('%s', (type, renderer) => {
  it.each(['', '   '])('stores no value for %j', (blank) => {
    const { input, form } = renderVariableField(renderer, { type });

    fireEvent.change(input, { target: { value: blank } });
    fireEvent.blur(input);

    expect(form.data).toEqual({});
  });

  it('keeps text with content as written', () => {
    const { input, form } = renderVariableField(renderer, { type });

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
      const { input, form } = renderVariableField(renderer, { type, spaceAfterVariable }, initial);

      await pickVariableAt(input, at);

      expect(form.data).toEqual({ field: stored });
    },
  );
});

describe('VariableTextArea minRows', () => {
  it('sets the textarea rows', () => {
    const { input } = renderVariableField(variableTextAreaControlRenderer, { type: 'VariableTextArea', minRows: 4 });

    expect(input.getAttribute('rows')).toBe('4');
  });

  it('leaves rows unset without minRows', () => {
    const { input } = renderVariableField(variableTextAreaControlRenderer, { type: 'VariableTextArea' });

    expect(input.hasAttribute('rows')).toBe(false);
  });
});
