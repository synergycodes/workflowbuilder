import { writeFileSync } from 'node:fs';
import path from 'node:path';

const RELATIVE_SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?(?:\/[^'"]*)?)\2/g;

export function rewriteDeclarationExtensions(emittedFiles: Map<string, string>): void {
  const declarations = new Set([...emittedFiles.keys()].filter((file) => file.endsWith('.d.ts')));

  for (const filePath of declarations) {
    const content = emittedFiles.get(filePath) ?? '';
    const rewritten = addDeclarationExtensions(filePath, content, declarations);
    if (rewritten !== content) writeFileSync(filePath, rewritten);
  }
}

export function addDeclarationExtensions(filePath: string, content: string, declarations: ReadonlySet<string>): string {
  const directory = path.posix.dirname(filePath);

  return content.replaceAll(RELATIVE_SPECIFIER, (_match, prefix: string, quote: string, specifier: string) => {
    const target = path.posix.join(directory, specifier);

    if (specifier.endsWith('.js') && declarations.has(`${target.slice(0, -'.js'.length)}.d.ts`)) {
      return `${prefix}${quote}${specifier}${quote}`;
    }
    if (declarations.has(`${target}.d.ts`)) {
      return `${prefix}${quote}${specifier}.js${quote}`;
    }
    if (declarations.has(`${target}/index.d.ts`)) {
      return `${prefix}${quote}${specifier}/index.js${quote}`;
    }

    throw new Error(
      `wb-ui:declaration-extensions: ${filePath} imports '${specifier}', which matches no emitted declaration`,
    );
  });
}
