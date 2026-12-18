import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import postcss, { type Rule } from 'postcss';

// The Label roles have a 100% line, which clips g, p and y in a field; a minimum height lets the Body line
// grow the field. Only a render in a browser shows either, so the sources are pinned here.
function declarations(file: string, selector: string): string[] {
  const css = readFileSync(path.join(import.meta.dirname, 'src', file), 'utf8');
  return postcss
    .parse(css)
    .nodes.filter((node): node is Rule => node.type === 'rule' && node.selectors.includes(selector))
    .flatMap((rule) => rule.nodes)
    .flatMap((node) => (node.type === 'decl' ? [`${node.prop}: ${node.value}`] : []));
}

const FONT_ROLES = {
  l: 'wb-text-body-m from global',
  m: 'wb-text-body-s from global',
  s: 'wb-text-body-s from global',
  xs: 'wb-text-body-s from global',
};

describe('single-line field text and height', () => {
  for (const [size, role] of Object.entries(FONT_ROLES)) {
    it(`.${size} has the exact field height`, () => {
      const height = declarations('shared/styles/field-control-height.module.css', `.${size}`);

      expect(height).toContain(`height: var(--wb-public-input-height-${size})`);
      expect(height.filter((declaration) => declaration.startsWith('min-height'))).toEqual(['min-height: 0']);
    });

    it(`.${size} composes a Body role`, () => {
      expect(declarations('shared/styles/input-font-size.module.css', `.${size}`)).toEqual([`composes: ${role}`]);
    });
  }

  it('centres the DatePicker date with flex, since its Body line is taller than the content box', () => {
    expect(declarations('components/date-picker/date-picker.module.css', '.container')).toEqual(
      expect.arrayContaining(['display: flex', 'align-items: center']),
    );
  });

  // justify-content would override the SDK's `text-align: left` on the trigger.
  it('aligns the DatePicker date horizontally with text-align on a label that fills the trigger', () => {
    const trigger = declarations('components/date-picker/date-picker.module.css', '.container');

    expect(trigger).toContain('text-align: center');
    expect(trigger.filter((declaration) => declaration.startsWith('justify-content'))).toEqual([]);
    expect(declarations('components/date-picker/date-picker.module.css', '.trigger-label')).toContain(
      'flex: 1 1 auto',
    );
  });
});
