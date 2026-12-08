import { JsonForms } from '@jsonforms/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import '../../../i18n/index';
import { horizontalLayoutRenderer } from '../../layouts/horizontal-layout/horizontal-layout';
import { labelRenderer } from '../label-control/label-control';
import { switchControlRenderer } from './switch-control';

describe('SwitchControl', () => {
  // HorizontalLayout pushes its last child to the right edge.
  it('is the last child of a HorizontalLayout row when it has no label', () => {
    const { container } = render(
      <JsonForms
        schema={{ type: 'object', properties: { allDay: { type: 'boolean' } } }}
        uischema={
          {
            type: 'HorizontalLayout',
            elements: [
              { type: 'Label', text: 'All day' },
              { type: 'Switch', scope: '#/properties/allDay' },
            ],
          } as never
        }
        data={{}}
        renderers={[horizontalLayoutRenderer, labelRenderer, switchControlRenderer]}
      />,
    );

    const row = container.querySelector('[class*="horizontal-layout"]')!;

    expect(row.lastElementChild!.contains(screen.getByRole('switch'))).toBe(true);
  });
});
