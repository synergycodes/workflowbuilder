import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { addDeclarationExtensions, rewriteDeclarationExtensions } from './declaration-extensions.mts';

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

  it('prefers a declaration file over a directory of the same name', () => {
    const withSiblingFile = new Set([...declarations, '/dist/components/menu.d.ts']);

    expect(addDeclarationExtensions('/dist/index.d.ts', "export * from './components/menu';", withSiblingFile)).toBe(
      "export * from './components/menu.js';",
    );
  });

  it('fails on a .js specifier that matches no emitted declaration', () => {
    expect(() => addDeclarationExtensions('/dist/index.d.ts', "export * from './missing.js';", declarations)).toThrow(
      /imports '.\/missing\.js', which matches no emitted declaration/,
    );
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

describe('rewrite declaration extensions', () => {
  it('writes rewritten declarations to disk and leaves other emitted files alone', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wb-ui-dts-'));

    try {
      const emitted = new Map([
        [path.join(root, 'index.d.ts'), "export * from './types';\n"],
        [path.join(root, 'types.d.ts'), 'export type Size = 1;\n'],
        [path.join(root, 'index.js'), "export * from './types';\n"],
      ]);
      for (const [file, content] of emitted) writeFileSync(file, content);

      rewriteDeclarationExtensions(emitted);

      expect(readFileSync(path.join(root, 'index.d.ts'), 'utf8')).toBe("export * from './types.js';\n");
      expect(readFileSync(path.join(root, 'types.d.ts'), 'utf8')).toBe('export type Size = 1;\n');
      expect(readFileSync(path.join(root, 'index.js'), 'utf8')).toBe("export * from './types';\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
