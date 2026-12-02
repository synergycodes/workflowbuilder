import { describe, expect, it } from 'vitest';

import { addDeclarationExtensions } from './declaration-extensions.mts';

const declarations = new Set([
  '/dist/index.d.ts',
  '/dist/types.d.ts',
  '/dist/components/accordion/index.d.ts',
  '/dist/components/accordion/accordion.d.ts',
  '/dist/components/input/input.d.ts',
  '/dist/components/menu/index.d.ts',
  '/dist/components/menu/menu.d.ts',
  '/dist/components/menu/menu-trigger-button.d.ts',
]);

describe('declaration extensions', () => {
  it('points a specifier at its declaration file with a .js extension', () => {
    expect(addDeclarationExtensions('/dist/index.d.ts', "export * from './types';", declarations)).toBe(
      "export * from './types.js';",
    );
  });

  it('points a specifier at its directory index', () => {
    expect(addDeclarationExtensions('/dist/index.d.ts', "export * from './components/accordion';", declarations)).toBe(
      "export * from './components/accordion/index.js';",
    );
  });

  it('rewrites import types, including ones that climb to the package root', () => {
    const content =
      "export declare const Input: import('../..').FieldControlProps & import('../menu/menu-trigger-button').X;";

    expect(addDeclarationExtensions('/dist/components/input/input.d.ts', content, declarations)).toBe(
      "export declare const Input: import('../../index.js').FieldControlProps & import('../menu/menu-trigger-button.js').X;",
    );
  });

  it('keeps the quote style of the original specifier', () => {
    expect(
      addDeclarationExtensions('/dist/components/menu/index.d.ts', 'export { Menu } from "./menu";', declarations),
    ).toBe('export { Menu } from "./menu.js";');
  });

  it('rewrites side-effect imports, including one of the current directory', () => {
    expect(
      addDeclarationExtensions('/dist/components/menu/menu.d.ts', "import '.';\nimport '../accordion';", declarations),
    ).toBe("import './index.js';\nimport '../accordion/index.js';");
  });

  it('leaves block comments alone, including relative imports in their examples', () => {
    const content = [
      "/** @example import { theme } from './my-theme'; import { T } from './types'; */",
      "export * from './types';",
    ].join('\n');

    expect(addDeclarationExtensions('/dist/index.d.ts', content, declarations)).toBe(
      content.replace("export * from './types';", "export * from './types.js';"),
    );
  });

  it("points '.' and '..' at the directory index even beside a file of the same name", () => {
    const withSiblingFiles = new Set([...declarations, '/dist/components/menu.d.ts', '/dist/components.d.ts']);

    expect(
      addDeclarationExtensions(
        '/dist/components/menu/menu.d.ts',
        "export * from '.';\nexport * from '../..';",
        withSiblingFiles,
      ),
    ).toBe("export * from './index.js';\nexport * from '../../index.js';");
  });

  it('points a specifier with a trailing slash at the directory index', () => {
    expect(addDeclarationExtensions('/dist/index.d.ts', "export * from './components/accordion/';", declarations)).toBe(
      "export * from './components/accordion/index.js';",
    );
  });

  it('leaves package specifiers alone', () => {
    const content = [
      "import { ReactNode } from 'react';",
      "import { Menu } from '@base-ui/react/menu';",
      'export declare function A(): import("react/jsx-runtime").JSX.Element;',
    ].join('\n');

    expect(addDeclarationExtensions('/dist/types.d.ts', content, declarations)).toBe(content);
  });

  it('leaves a specifier that already has an extension alone', () => {
    const content = "export * from './types.js';";

    expect(addDeclarationExtensions('/dist/index.d.ts', content, declarations)).toBe(content);
  });

  it('fails on a specifier that matches no emitted declaration', () => {
    expect(() => addDeclarationExtensions('/dist/index.d.ts', "export * from './missing';", declarations)).toThrow(
      /imports '.\/missing', which matches no emitted declaration/,
    );
  });
});
