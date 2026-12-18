import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { HEAD } from '../ui/postcss-scope-prefix.mjs';

const sourceDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');

// The plugin accepts a class glued to the UI head as prefixed, so such a selector builds at UI weight, not SDK weight.
// Whitespace, line breaks included, may sit anywhere inside the head, but not between the head and the class.
const uiHeadGluedToClass = new RegExp(
  [...HEAD.ui.replaceAll(/\s/g, '')]
    .map((character) => character.replace(/[\\^$.*+?()[\]{}|]/, String.raw`\$&`))
    .join(String.raw`\s*`) + String.raw`\.`,
  'g',
);

describe('hand-written SDK selectors', () => {
  it('glue a class onto the SDK head, never onto the UI head', () => {
    const stale = fs
      .readdirSync(sourceDirectory, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => {
        const css = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
        return [...css.matchAll(uiHeadGluedToClass)].map(
          (match) => `src/${file}:${css.slice(0, match.index).split('\n').length}`,
        );
      });

    expect(stale).toEqual([]);
  });
});
