import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import postcss, { type Root } from 'postcss';

import { DEFAULTS_LAYER } from '../ui/postcss-layer-root-defaults.mjs';
import { editorPostcssPlugins } from '../ui/postcss-pipeline.mjs';

const packageDirectory = path.dirname(fileURLToPath(import.meta.url));

function stylesheetsIn(directory: string): string[] {
  return fs
    .readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => path.join(directory, file));
}

function layeredDefaults(root: Root): string[] {
  const names: string[] = [];
  root.walkAtRules('layer', (layer) => {
    if (layer.params.trim() !== DEFAULTS_LAYER) return;
    layer.walkDecls(/^--/, (declaration) => {
      names.push(declaration.prop);
    });
  });
  return names;
}

// Reads SDK source: in the built SDK CSS the bundled UI copy's own duplicates (the button and nav button icon sizes)
// would look like SDK restatements.
describe('layered variable defaults', () => {
  it('are not declared by the SDK when the UI library already declares them', async () => {
    const uiDefaults = new Set(
      stylesheetsIn(path.join(packageDirectory, '../ui/dist')).flatMap((file) =>
        layeredDefaults(postcss.parse(fs.readFileSync(file, 'utf8'))),
      ),
    );
    expect(uiDefaults.size).toBeGreaterThan(0);

    const restated: string[] = [];
    for (const file of stylesheetsIn(path.join(packageDirectory, 'src'))) {
      const result = await postcss(editorPostcssPlugins('sdk')).process(fs.readFileSync(file, 'utf8'), { from: file });
      for (const name of layeredDefaults(result.root)) {
        if (uiDefaults.has(name)) restated.push(`${name} in ${path.relative(packageDirectory, file)}`);
      }
    }

    expect(restated).toEqual([]);
  });
});
