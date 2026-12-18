import type { AtRule, Plugin, Root, Rule } from 'postcss';

import { isThemeScopedDefaults, targetsRoot } from './postcss-layer-root-defaults.mjs';

// Scopes every selector to the editor with enough weight to beat host resets; the id `#\#` (id "#") only adds
// weight, `.workflow-builder-root` is what matches. No page uses that id, unlike a word such as `wb`.
// Ladder and skips: css-layers.md, "The prefix ladder".

export type PrefixStrength = 'vendored' | 'ui' | 'sdk';

// What every prefix and every hand-glued selector (shell, popup container, theme) starts with.
export const HEAD: Record<PrefixStrength, string> = {
  vendored: ':where(.workflow-builder-root)',
  ui: String.raw`:is(#\#, .workflow-builder-root)`,
  // `x x x` matches nothing; its three element-level selectors settle ties with UI rules for the SDK (css-layers.md).
  sdk: String.raw`:is(x x x#\#, .workflow-builder-root)`,
};

export const PREFIX: Record<PrefixStrength, string> = {
  vendored: `${HEAD.vendored} `,
  ui: `${HEAD.ui} `,
  sdk: `${HEAD.sdk}.workflow-builder-root `,
};

// Minified CSS drops the spaces around `(`, `,` and `)`; the spaces in `x x x` are combinators and must stay.
function compact(selector: string): string {
  return selector
    .trim()
    .replaceAll(/\s+/g, ' ')
    .replaceAll(/\s*([(),])\s*/g, '$1');
}

const COMPACT_HEADS = (Object.entries(HEAD) as [PrefixStrength, string][]).map(
  ([strength, head]) => [strength, compact(head)] as const,
);

// The rung a prefixed selector belongs to, read from its head; undefined when it starts with none.
export function rungOf(selector: string): PrefixStrength | undefined {
  const text = compact(selector);
  return COMPACT_HEADS.find(([, head]) => text.startsWith(head))?.[0];
}

// The bare root class followed by a descendant or child combinator: the scoped resets (`.workflow-builder-root
// button`). A sibling combinator would reach the host's elements next to the editor, so it does not count.
export function startsWithBareRoot(selector: string): boolean {
  return /^\.workflow-builder-root(?:\s+(?![+~])|\s*>\s*)\S/.test(selector.trim());
}

// Shared with the built-CSS checker so what the plugin leaves alone and what the checker accepts never drift apart.
export function isScoped(selector: string): boolean {
  return rungOf(selector) !== undefined || startsWithBareRoot(selector);
}

// The editor box or the popup container at the start of a selector, including the bare root with a state or a
// sibling: a descendant prefix never matches them, so the rule would be dead or reach the box's siblings.
export function startsWithBoxClass(selector: string): boolean {
  return (
    /^\.(?:workflow-builder-root(?:-shell)?|wb-portal)(?![\w-])/.test(selector.trim()) && !startsWithBareRoot(selector)
  );
}

// Allowlist, as in postcss-box-sizing: @keyframes, @font-face, @layer and unknown at-rules are left alone.
const STYLING_CONTEXTS = new Set(['media', 'supports', 'container']);

export type ScopePrefixOptions = {
  strength: PrefixStrength;
  vendoredFiles?: RegExp;
  // Files outside it pass through untouched (an app build also feeds the plugin its own CSS).
  include?: RegExp;
};

// Base styles (typography roles, the base button) write `:where()` in the source, so they keep only the
// prefix's weight and every component rule overrides them.
function prefixSelector(selector: string, prefix: string): string {
  const trimmed = selector.trim();

  // Prefixed already, or a scoped reset, which keeps one class of weight on purpose.
  if (isScoped(trimmed)) return selector;

  // The theme attribute sits on the box, so the scope class is glued on, not a descendant.
  // Bare variable-only blocks never get here: prefixRule leaves them as defaults.
  if (trimmed.startsWith('[data-wb-theme')) return prefix.trimEnd() + trimmed;

  return prefix + trimmed;
}

function prefixRule(rule: Rule, { strength, vendoredFiles }: ScopePrefixOptions): void {
  if (targetsRoot(rule) || isThemeScopedDefaults(rule)) return;

  const boxSelector = rule.selectors.find(startsWithBoxClass);
  if (boxSelector) {
    throw rule.error(
      `\`${boxSelector.trim()}\` names the editor box, which a descendant prefix never matches. Write the rule with the glued prefix (\`${HEAD[strength]}.<class>\`) or as a scoped reset (\`.workflow-builder-root button\`).`,
    );
  }

  const file = rule.source?.input.file ?? '';
  const isVendored = vendoredFiles?.test(file) ?? false;
  const prefix = PREFIX[isVendored ? 'vendored' : strength];
  const selectors = rule.selectors.map((selector) => prefixSelector(selector, prefix));

  if (selectors.some((selector, index) => selector !== rule.selectors[index])) {
    rule.selectors = selectors;
  }
}

function prefixRules(container: Root | AtRule, options: ScopePrefixOptions): void {
  for (const node of container.nodes ?? []) {
    if (node.type === 'rule') prefixRule(node, options);
    else if (node.type === 'atrule' && STYLING_CONTEXTS.has(node.name)) prefixRules(node, options);
  }
}

export function scopePrefixPlugin(options: ScopePrefixOptions): Plugin {
  return {
    postcssPlugin: 'postcss-scope-prefix',
    prepare() {
      return {
        OnceExit(root) {
          if (options.include && !options.include.test(root.source?.input.file ?? '')) return;
          prefixRules(root, options);
        },
      };
    },
  };
}

scopePrefixPlugin.postcss = true;
