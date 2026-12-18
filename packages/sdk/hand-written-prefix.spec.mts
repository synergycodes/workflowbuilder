import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { HEAD } from '../ui/postcss-scope-prefix.mjs';

const sourceDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');

// The plugin accepts the UI head as already prefixed, so a selector left on the old SDK text builds at UI weight.
const uiHeadGluedToClass = new RegExp(
  `${HEAD.ui.replaceAll(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`).replaceAll(' ', String.raw`\s*`)}\\.`,
);

describe('hand-written SDK selectors', () => {
  it('glue a class onto the SDK head, never onto the UI head', () => {
    const stale = fs
      .readdirSync(sourceDirectory, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) =>
        fs
          .readFileSync(path.join(sourceDirectory, file), 'utf8')
          .split('\n')
          .flatMap((line, index) => (uiHeadGluedToClass.test(line) ? [`src/${file}:${index + 1}`] : [])),
      );

    expect(stale).toEqual([]);
  });
});
