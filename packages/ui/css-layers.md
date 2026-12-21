# CSS layers and scoping

Why it is built this way, with the rejected alternatives: [`style-boundary.decision-log.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/ui/style-boundary.decision-log.md).

`@workflowbuilder/ui` (and the SDK, which follows the same model) uses one cascade layer, for
variables only:

```css
@layer wb-ui.base;
```

`wb-ui.base` holds variable defaults (primitives on `:root`, themed tokens and `--wb-public-*`
defaults on `[data-wb-theme]`) and `@font-face`. Every rule that paints is unlayered and scoped
by a selector prefix.

## The build path

Three builds run in order, each consuming the previous one's `dist`. Which plugins stages 2 and 3
run, in which order and on which files, is decided once in `postcss-pipeline.mts`:

| Stage                | Input                                                                           | Steps, in order                                                                                                                                                                                                         | Output                                        |
| -------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 1. `packages/tokens` | `tokens.json` (Figma export)                                                    | Style Dictionary: primitives and Canvas to `:root`, themed sets to `[data-wb-theme='light' \| 'dark']`, sizes to rem. No PostCSS                                                                                        | `tokens.css`                                  |
| 2. `packages/ui`     | `tokens.css`, component `*.module.css`                                          | Token copy: stamp the order and wrap in `@layer wb-ui.base`. Components: CSS modules hashing, then `postcss-box-sizing`, `postcss-layer-root-defaults`, `postcss-scope-prefix` (`ui`), minify, `check-built-css.ts`     | `dist/tokens.css`, `dist/index.css`           |
| 3. `packages/sdk`    | `src/index.css`: UI tokens, `@xyflow/react` CSS, UI dist, SDK and icons modules | CSS modules hashing, then `editorPostcssPlugins('sdk')`: `postcss-layer-root-defaults` and `postcss-scope-prefix` (`sdk`, React Flow as vendored), limited to SDK files by `include`; minify, `check-built-css.ts dist` | `dist/style.css`, the one file a host imports |

CSS modules runs before the project plugins, which work in `OnceExit`, so the plugins see
already-hashed selectors; that is why a foreign class has to be in `:global()`. The UI dist passes
through the SDK build unchanged, because the plugins recognise their own prefix.

The demo and AI Studio skip stage 3 in dev and production builds alike: they alias
`@workflowbuilder/sdk` to its source and run `editorPostcssPlugins('sdk')` themselves, so the checker
never sees their output. Run `pnpm build:lib` before pushing an SDK style change; `pr-check.yml`
runs it on every PR.

## Where a value comes from

No component rule holds a literal value. The browser resolves a chain of variables when it
renders, and `data-wb-theme` on the editor box decides which themed block applies. The date
picker dropdown background in dark mode:

```css
.calendar {
  background: var(--wb-public-date-picker-dropdown-background);
} /* component rule, index.css */
[data-wb-theme] {
  --wb-public-date-picker-dropdown-background: var(--wb-ds-ui-bg-base);
} /* public default, wb-ui.base   */
[data-wb-theme='dark'] {
  --wb-ds-ui-bg-base: var(--wb-ds-colors-gray-700);
} /* themed token, tokens.css */
:root {
  --wb-ds-colors-gray-700: #27282b;
} /* primitive, tokens.css     */
```

A host retheming the editor overrides `--wb-ds-*` or `--wb-public-*` on `.workflow-builder-root`;
an unlayered declaration there beats every layered default above it. Primitive tokens
(`--wb-ds-colors-*`, `--wb-ds-space-*`, `--wb-ds-size-*`, `--wb-ds-radius-*`) are the exception:
override them on `:root`, where the canvas tokens read them. `--wb-public-*` is the supported
contract; `--wb-ds-*` names can change in a minor release.

## Why the defaults stay layered

A consumer override on `.workflow-builder-root` is unlayered, so it beats the layered default
declared on the same element whatever the load order, including a lazily loaded component
stylesheet that arrives later. Sources write public and SDK defaults on `[data-wb-theme]` and
keep `:root` for design tokens; the build only wraps them in the layer
(`postcss-layer-root-defaults.mts` for component CSS, the token-copy transform in
`vite.config.mts` for the generated token files).

Inside the layer the later declaration of a name wins, so a default the SDK and the UI both
declared would follow whichever copy of the UI CSS loads later. The SDK therefore declares no
default the UI declares; `packages/sdk/layered-defaults.spec.mts` enforces it.

## Why painting rules are unlayered

A layered rule loses to every unlayered rule on the page, so a host reset (`button { all: unset }`,
Bootstrap's reboot, Tailwind's preflight) restyled the editor in 3.x. Unlayered and prefixed, our
rules win by specificity instead.

## The prefix ladder

`postcss-scope-prefix.mts` prefixes every selector at build time:

| Source                                     | Prefix                                                         | Added weight                     |
| ------------------------------------------ | -------------------------------------------------------------- | -------------------------------- |
| Vendored CSS (react-day-picker, `@xyflow`) | `:where(.workflow-builder-root) `                              | (0,0,0)                          |
| Base styles (`:where()` written in source) | `:is(#\#, .workflow-builder-root) :where(…)`                   | (1,0,0), own selector weightless |
| UI components                              | `:is(#\#, .workflow-builder-root) `                            | (1,0,0)                          |
| SDK modules                                | `:is(x x x#\#, .workflow-builder-root).workflow-builder-root ` | (1,1,3)                          |

`#\#` (the id `#`) is a made-up id: `:is()` takes the weight of its heaviest argument, so the rule
gets an id's weight while only the class has to match. It is chosen so no page carries it; a word
such as `wb` (the 4.0 previews used `#wb`) could be a host's real id and pull host markup in. The ladder makes vendored CSS lose to our
theming and base styles lose to every component rule, without depending on stylesheet order;
between UI rules and SDK overrides, weight decides as described below, never stylesheet order. Host rules without an id or `!important` lose to all but the
vendored rules.

The SDK head's first argument, `x x x#\#`, matches nothing, like `#\#`, and adds three element-level
selectors to the class the SDK prefix already leads by. An app whose own copy of
`@workflowbuilder/ui` loads after the SDK's stylesheet re-declares every UI rule later in the page,
so a tie between an SDK rule and a UI rule would go to the UI. With the lead, stylesheet order never
decides between a rule at the SDK rung and a UI rule. The SDK rule wins unless the UI rule has two
or more class-level selectors (classes, attributes, pseudo-classes) more than it, and that UI rule
then wins in any order too. The lead is enough while no UI selector has three element-level
selectors; the built-CSS checker reports one that does (`built-css-pitfalls.md`, "Element-heavy UI
selector").

The plugin leaves alone: rules inside `@layer`, `@keyframes` and `@font-face`; `:root…` and bare
`[data-wb-theme…]` variable blocks; selectors that start with the head of a prefix, its
`:is(…)` or `:where(…)` part (compared with the spaces around `(`, `,` and `)` ignored, since the
UI dist the SDK re-reads is minified, but the spaces in `x x x` kept); and the scoped resets that start with the bare root class followed by a descendant or
child combinator (`.workflow-builder-root button`). Rules on the editor box itself are written
with the glued head by hand (`:is(x x x#\#, .workflow-builder-root).workflow-builder-root-shell`),
since a descendant prefix would
never match the box: the plugin fails the build on a selector that starts with
`.workflow-builder-root-shell`, `.wb-portal`, or the bare root with a state or a sibling
combinator. A `[data-wb-theme…] .x` selector gets the
prefix glued on, because the attribute sits on the box. In a `*.module.css` file any hand-written
root class (or other foreign class: `.wb-portal`, React Flow, Ace, react-day-picker) goes inside
`:global(…)`, or CSS modules hashes it and the rule matches nothing; the checker reports a hashed
foreign class.

## Establishing the order

The order is fixed by the **first** `@layer` declaration the browser sees. The build
(`combine-css-bundle.mts`) stamps `@layer wb-ui.base;` at the top of **every** emitted stylesheet
(the combined `index.css`, `styles.css`, and each per-component file in `dist/assets/`).
Duplicate statements are no-ops, so any import order and any bundler is safe, and a single
built file copied out of the package stays self-contained.

Do **not** replace the stamped statement with a shared `@import`: a relative import breaks
silently when a file is copied out alone, and constructed stylesheets ignore `@import`.

`scripts/check-stylesheet.ts` (run by `check-built-css.ts` on both dists) fails the build on a
missing order statement, an unknown layer name, a painting rule inside `@layer`, or an
unprefixed rule outside it. See [`built-css-pitfalls.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/ui/built-css-pitfalls.md).

## box-sizing

In this package `box-sizing: border-box` is injected into every styling rule of every
`*.module.css` at build time by `postcss-box-sizing.mts`; you will not find the declarations
in source (rationale: [`postcss-box-sizing.decision-log.md`](https://github.com/synergycodes/workflowbuilder/blob/main/packages/ui/postcss-box-sizing.decision-log.md)). The SDK does not run that plugin;
it ships one weightless `:where(.workflow-builder-root) *` rule, so host `box-sizing` rules win
inside custom nodes and panels.

## Third-party CSS

Stylesheets we don't author are imported unlayered (`@import 'react-day-picker/style.css';` in
`date-picker/variables.css`, `@xyflow/react/dist/style.css` in the SDK) and prefixed with the
vendored, weightless form. Their own selectors still beat bare host tag resets, and our themed
rules beat them by the ladder above.
