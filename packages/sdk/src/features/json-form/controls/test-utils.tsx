import type { JsonSchema7 } from '@jsonforms/core';
import { JsonForms } from '@jsonforms/react';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';

import { workflowBuilderValidator } from '../../../utils/validation/workflow-builder-validator/workflow-builder-validator';

type JsonFormsProps = ComponentProps<typeof JsonForms>;
type Renderer = JsonFormsProps['renderers'][number];
type Middleware = NonNullable<JsonFormsProps['middleware']>;

type RenderFieldOptions = {
  renderer: Renderer;
  uischema: Record<string, unknown>;
  field?: JsonSchema7;
  data?: Record<string, unknown>;
  role: string;
};

// JsonForms debounces `onChange`; the middleware sees each change as it happens.
export function renderField({ renderer, uischema, field = { type: 'string' }, data = {}, role }: RenderFieldOptions) {
  const form: { data?: unknown } = {};
  const track: Middleware = (state, action, reduce) => {
    const next = reduce(state, action);
    form.data = next.data;
    return next;
  };
  render(
    <JsonForms
      schema={{ type: 'object', properties: { field } }}
      uischema={{ scope: '#/properties/field', ...uischema } as never}
      data={data}
      renderers={[renderer]}
      ajv={workflowBuilderValidator}
      middleware={track}
    />,
  );
  return { input: screen.getByRole(role), form };
}
