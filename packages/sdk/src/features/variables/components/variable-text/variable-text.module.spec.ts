import { readFileSync } from 'node:fs';
import path from 'node:path';

// Vitest stubs CSS modules, so the rules are read from disk.
const css = readFileSync(path.join(import.meta.dirname, 'variable-text.module.css'), 'utf8').replaceAll(
  /\/\*[\s\S]*?\*\//g,
  '',
);

describe('variable-text.module.css', () => {
  it('lets the multi-line input scroll with the wheel', () => {
    expect(css).toMatch(/(^|\n)\.multiLine \.input\s*\{[^}]*overflow-y:\s*auto/);
  });

  it('reserves the same scrollbar gutter on both multi-line layers, so the highlights wrap like the text', () => {
    expect(css).toMatch(/(^|\n)\.multiLine \.input,\s*\.multiLine \.highlighter\s*\{[^}]*scrollbar-gutter:\s*stable/);
  });

  it('keeps a multi-line input with explicit rows at least that many lines tall', () => {
    expect(css).toMatch(
      /(^|\n)\.multiLine \.input\[rows\]\s*\{[^}]*min-height:\s*calc\(var\(--wb-variable-text-rows\) \* 1lh/,
    );
  });

  it('keeps the scroll off the base input rule, which the single-line variant uses', () => {
    expect(css).toMatch(/(^|\n)\.input\s*\{[^}]*overflow:\s*hidden/);
  });
});
