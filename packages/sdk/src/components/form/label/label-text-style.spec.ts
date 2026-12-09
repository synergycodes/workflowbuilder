import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import postcss from 'postcss';

// A Label role (100% line) clips g, p and y under the label's `overflow: hidden`; only a browser render shows it.
describe('form label text style', () => {
  it('composes Body S', () => {
    const css = readFileSync(path.join(import.meta.dirname, 'label.module.css'), 'utf8');
    const compositions: string[] = [];
    postcss.parse(css).walkRules((rule) => {
      if (!rule.selectors.includes('.container')) return;
      rule.each((node) => {
        if (node.type === 'decl' && node.prop === 'composes') compositions.push(node.value);
      });
    });

    expect(compositions).toEqual(['wb-text-body-s from global']);
  });
});
