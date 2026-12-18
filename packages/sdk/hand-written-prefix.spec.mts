import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { rungOf } from '../ui/postcss-scope-prefix.mjs';

const sourceDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');
const madeUpIdHead = /:is\([^)]*#\\#[^)]*\)/g;

// The plugin takes any known head as prefixed, so a UI head here builds at UI weight and an unknown one is prefixed
// again. The UI head is allowed only in front of `:where()`, for the base-weight rules.
describe('hand-written SDK selectors', () => {
  it('start with the SDK head, or with the UI head only in front of :where()', () => {
    const wrong = fs
      .readdirSync(sourceDirectory, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => {
        const css = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
        return [...css.matchAll(madeUpIdHead)]
          .filter((match) => {
            const rung = rungOf(match[0]);
            const rest = css.slice(match.index + match[0].length);
            return !(rung === 'sdk' || (rung === 'ui' && /^\s+:where\(/.test(rest)));
          })
          .map((match) => `src/${file}:${css.slice(0, match.index).split('\n').length}`);
      });

    expect(wrong).toEqual([]);
  });
});
