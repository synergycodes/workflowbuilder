import { selectorSpecificity } from '@csstools/selector-specificity';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

import postcss, { type Rule } from 'postcss';

import { editorPostcssPlugins } from './postcss-pipeline.mts';

type Weight = [ids: number, classes: number, elements: number];

const packageDirectory = path.dirname(fileURLToPath(import.meta.url));
// The pipeline picks the prefix strength from the stylesheet's path, so these must stay real UI and SDK files.
const stylesheetOf = {
  ui: path.join(packageDirectory, 'src/components/chip/chip.module.css'),
  sdk: path.join(packageDirectory, '../sdk/src/features/snackbar/snackbar-container.module.css'),
};

async function prefixed(selector: string, bundle: 'ui' | 'sdk'): Promise<string> {
  const result = await postcss(editorPostcssPlugins(bundle)).process(`${selector} { color: red }`, {
    from: stylesheetOf[bundle],
  });
  return (result.root.first as Rule).selector;
}

async function weight(selector: string, bundle: 'ui' | 'sdk'): Promise<Weight> {
  const specificity = selectorSpecificity(selectorParser().astSync(await prefixed(selector, bundle)).first);
  return [specificity.a, specificity.b, specificity.c];
}

function heavier(left: Weight, right: Weight): boolean {
  const column = left.findIndex((value, index) => value !== right[index]);
  return column !== -1 && left[column] > right[column];
}

describe('SDK prefix weight against the UI prefix', () => {
  it('leads by one class and three element-level selectors', async () => {
    const [sdk, ui] = [await weight('.a', 'sdk'), await weight('.a', 'ui')];
    expect(sdk.map((value, index) => value - ui[index])).toEqual([0, 1, 3]);
  });

  it.each([
    ['two classes', '.a .b'],
    ['two classes and two elements', '.a .b div span'],
  ])('lets a one-class SDK rule outweigh a UI rule with %s', async (_, uiSelector) => {
    expect(heavier(await weight('.a', 'sdk'), await weight(uiSelector, 'ui'))).toBe(true);
  });

  it('lets a UI rule with three classes outweigh a one-class SDK rule', async () => {
    expect(heavier(await weight('.a .b .c', 'ui'), await weight('.a', 'sdk'))).toBe(true);
  });
});
