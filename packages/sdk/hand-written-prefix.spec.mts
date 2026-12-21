import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { rungOf } from '../ui/postcss-scope-prefix.mjs';

const sourceDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');
const madeUpIdHead = /:is\([^)]*#\\#[^)]*\)/g;

type Heads = { found: number; wrong: number[] };

function headsIn(css: string): Heads {
  const matches = [...css.matchAll(madeUpIdHead)];
  const wrong = matches
    .filter((match) => {
      const rung = rungOf(match[0]);
      const rest = css.slice(match.index + match[0].length);
      return !(
        (rung === 'sdk' && /^\.(?:workflow-builder-root(?:-shell)?|wb-portal)(?![\w-])/.test(rest)) ||
        (rung === 'ui' && /^\s+:where\(/.test(rest))
      );
    })
    .map((match) => css.slice(0, match.index).split('\n').length);
  return { found: matches.length, wrong };
}

// The plugin takes any known head as prefixed, so a UI head here builds at UI weight and an unknown one is prefixed
// again. The SDK head needs a root class glued on; the UI head is allowed only in front of `:where()`.
describe('hand-written SDK selectors', () => {
  it('start with the glued SDK head, or with the UI head only in front of :where()', () => {
    const files = fs
      .readdirSync(sourceDirectory, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'));
    const heads = files.map((file) => ({
      file,
      ...headsIn(fs.readFileSync(path.join(sourceDirectory, file), 'utf8')),
    }));

    expect(heads.reduce((sum, { found }) => sum + found, 0)).toBeGreaterThan(0);
    expect(heads.flatMap(({ file, wrong }) => wrong.map((line) => `src/${file}:${line}`))).toEqual([]);
  });

  it('flag an SDK head without the glued root class, which weighs only (1,1,3)', () => {
    expect(headsIn(String.raw`:is(x x x#\#, .workflow-builder-root) .x { color: red }`).wrong).toEqual([1]);
  });
});
