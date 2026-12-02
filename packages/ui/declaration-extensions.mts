import { writeFileSync } from 'node:fs';
import path from 'node:path';

const COMMENT_OR_RELATIVE_SPECIFIER =
  /\/\*[\s\S]*?\*\/|(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?(?:\/[^'"]*)?)\2/g;
const DIRECTORY_SPECIFIER = /(?:^|\/)\.{1,2}$|\/$/;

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

  return content.replaceAll(
    COMMENT_OR_RELATIVE_SPECIFIER,
    (match, prefix: string | undefined, quote: string | undefined, specifier: string | undefined) => {
      if (specifier === undefined) return match;

      const resolved = withExtension(specifier, path.posix.join(directory, specifier), declarations);
      if (resolved === undefined) {
        throw new Error(
          `wb-ui:declaration-extensions: ${filePath} imports '${specifier}', which matches no emitted declaration`,
        );
      }

      return `${prefix}${quote}${resolved}${quote}`;
    },
  );
}

function withExtension(specifier: string, target: string, declarations: ReadonlySet<string>): string | undefined {
  if (DIRECTORY_SPECIFIER.test(specifier)) {
    return declarations.has(path.posix.join(target, 'index.d.ts'))
      ? `${specifier.replace(/\/$/, '')}/index.js`
      : undefined;
  }
  if (specifier.endsWith('.js') && declarations.has(`${target.slice(0, -'.js'.length)}.d.ts`)) return specifier;
  if (declarations.has(`${target}.d.ts`)) return `${specifier}.js`;
  if (declarations.has(`${target}/index.d.ts`)) return `${specifier}/index.js`;
  return undefined;
}
