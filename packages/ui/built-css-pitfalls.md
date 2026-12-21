# Built CSS pitfalls

This catalogue records CSS failure classes that have affected Workflow Builder builds. The labels under **Automated?** match `scripts/check-built-css.ts`, package scripts, or focused tests. Adding, removing, or weakening a check requires updating its section here in the same change.

The checker runs over this package's `dist` (the `ui` bundle) and over any extra dist directory
passed as an argument (the `sdk` bundle; the SDK passes its own). The prefix and layer contract
applies to both, because both builds take their plugins from `postcss-pipeline.mts`. Two checks
run on the UI dist alone: the `[data-wb-theme]`-in-`wb-ui.base` placement of public defaults (a
consumer bundle may set a public variable on its own subtree as a scoped override) and the SDK
prefix, which the SDK dist carries legitimately.

The demo and AI Studio alias `@workflowbuilder/sdk` to its source, so their dev servers never
produce a dist for the checker to read; they run `editorPostcssPlugins('sdk')` from
`postcss-pipeline.mts` themselves and show the change at once. That is deliberate: the
checker's verdict comes from `pnpm build:lib` instead, run before a push and again by
`pr-check.yml` on every PR.

## Malformed `var()` argument

**What breaks** - A declaration such as `color: var(token)` is invalid, so the intended color, size, or other value disappears.

**Why it is silent** - Browsers discard the declaration during value resolution without logging an application error.

**How to spot it** - Search built declarations for `var(` whose first non-space characters are not `--`, then inspect the declaration in browser developer tools. At source level, also respect `wb/no-system-token-fallbacks`: the public font-family variables require fallbacks, while every other system variable forbids them because a fallback can hide a typo.

**Automated?** - Yes. `Malformed var() argument` walks declaration values in every checked dist stylesheet.

## Unprefixed built CSS

**What breaks** - A rule without the scope prefix is too weak to beat a host page's unlayered resets (Bootstrap's `button`, `.app button`), so the host restyles editor controls, and it can match host elements outside the editor.

**Why it is silent** - The stylesheet is valid; the host rule simply wins on specificity.

**How to spot it** - Parse dist CSS. Outside `@layer`, every rule must start with the head of a prefix, `:is(#\#, .workflow-builder-root)` (UI), `:is(x x x#\#, .workflow-builder-root)` (SDK) or `:where(.workflow-builder-root)` (third-party files), compared with the spaces around `(`, `,` and `)` ignored but the spaces in `x x x` kept, or be a scoped reset under the bare root class followed by a descendant or child combinator (`.workflow-builder-root button`). A sibling combinator (`.workflow-builder-root ~ div`) would reach the host's elements next to the editor and is reported. The editor box's own rules glue their class onto the SDK head (`:is(x x x#\#, .workflow-builder-root).workflow-builder-root-shell`); a bare `.workflow-builder-root-shell` rule is reported here, and `postcss-scope-prefix.mts` fails the build on it before that. `@keyframes` and `@font-face` stand alone; `@media`, `@supports` and `@container` are checked inside. The prefix comes from the plugin, so a rule without one usually means a stylesheet bypassed the PostCSS pipeline.

**Automated?** - Yes, in every checked dist. `Unprefixed built CSS` checks root-level rules and recurses into the conditional at-rules; any other at-rule is flagged for a human look.

## Wrong prefix strength

**What breaks** - Two prefix strengths come from filename lists (`VENDORED_FILES` and `SDK_FILES` in `postcss-pipeline.mts`); base styles take theirs from the `:where()` they write in source; the SDK's hand-glued selectors (editor box, shell, popup container) take theirs from the head they write in source. Vendored CSS at component weight beats our theming; a base style without `:where()` gets full component weight and beats the variants that should override it. A hand-written head the plugin does not recognise, through a typo or a later change to `HEAD`, is prefixed again, and the rule matches nothing.

**Why it is silent** - Every weight is a valid prefix, so `Unprefixed built CSS` accepts any of them on any rule.

**How to spot it** - Check a known selector per class in the output: the base button behind `:where()`, react-day-picker and `@xyflow` behind `:where(.workflow-builder-root)`, a component module at full weight.

**Automated?** - Partly in the dist, mostly as tests. `SDK prefix in the UI dist` refuses the heaviest prefix in this package's dist; the reverse cannot be checked, because the SDK dist carries the UI rules it re-reads. `prefix-strength.spec.mts` (UI) runs real source files through the UI options and pins the base-file list by name; `packages/sdk/postcss-pipeline.spec.mts` does the same for the SDK paths. `packages/sdk/hand-written-prefix.spec.mts` requires every made-up-id head in SDK source to be the SDK head with a root class glued on, or the UI head in front of `:where()`.

## SDK prefix in the UI dist

**What breaks** - A UI rule emitted with the SDK prefix (`:is(x x x#\#, .workflow-builder-root).workflow-builder-root `) weighs one class and three element-level selectors more than every other UI rule, so it beats the component variants and SDK overrides that should win over it.

**Why it is silent** - The SDK prefix is a valid scope prefix, so `Unprefixed built CSS` accepts it.

**How to spot it** - Search this package's dist for selectors that start with the SDK head, `:is(x x x#\#,.workflow-builder-root)` as the minifier writes it, whatever follows: a descendant, a glued class such as the shell's, or an element name.

**Automated?** - Yes, for this package's dist only. `SDK prefix in the UI dist` reads the rung from each selector's head (`rungOf` in `postcss-scope-prefix.mts`) and checks every rule outside `@layer`, also inside the conditional at-rules.

## Element-heavy UI selector

**What breaks** - The SDK prefix leads the UI prefix by one class and three element-level selectors (element names and pseudo-elements), so a UI rule never ties with an SDK rule and stylesheet order never decides between them (`css-layers.md`, "The prefix ladder"). A UI selector with three or more element-level selectors can tie with an SDK rule again, and a host that loads `@workflowbuilder/ui` after the SDK's stylesheet then gets the UI rule.

**Why it is silent** - With one copy of the UI CSS the order inside the SDK's stylesheet is fixed, so the tie resolves the same way in every app that loads no second copy. Nothing differs until a host does.

**How to spot it** - Compute the specificity of every selector that starts with the UI head: what stands inside `:where()` counts as nothing, `:is()` as its heaviest argument, a pseudo-element as an element name. The third number must stay below three. Restructure an offending selector with a class on the inner element in place of element names (`.menu .item` rather than `.menu ul li a`), or wrap the element part in `:where()` when it should add no weight.

**Automated?** - Yes, in every checked dist; the SDK dist carries the UI rules it re-reads. `Element-heavy UI selector` names the selector.

## Box class behind a combinator

**What breaks** - `.workflow-builder-root-shell` (the editor box) and `.wb-portal` (the popup container under `<body>`) have no ancestor that carries the root class, so a selector that reaches them through a combinator (`:is(x x x#\#, .workflow-builder-root).workflow-builder-root .workflow-builder-root-shell`) matches nothing. The box loses its geometry or the container its `display: contents`, and the rule looks correctly prefixed.

**Why it is silent** - The selector is valid and carries the prefix; it is only never satisfied.

**How to spot it** - Search built selectors for a space or combinator followed by `.workflow-builder-root-shell` or `.wb-portal`. In source, rules on the box are written with the glued head by hand; the plugin fails the build when it meets a bare box class at the start of a selector.

**Automated?** - Yes, in every checked dist. `Box class behind a combinator` checks every rule outside `@layer`, also inside the conditional at-rules.

## Defaults block outside `@layer`

**What breaks** - A variable-only `:root` or `[data-wb-theme…]` block that is not inside `@layer wb-ui.base` ties with a consumer's `.workflow-builder-root { --wb-public-… }` override, so stylesheet order decides whether the documented customization works.

**Why it is silent** - Both declarations are valid; without the layer the shipped default is an ordinary rule.

**How to spot it** - Search dist for `:root` and `[data-wb-theme` rules that hold only custom properties and sit outside the layer, including inside `@media`, `@supports` and `@container`. `postcss-layer-root-defaults.mts` wraps those blocks in place, so one outside the layer means the file bypassed the plugin or the block mixes in a painting declaration.

**Automated?** - Yes, in every checked dist. `Defaults block outside @layer` checks every rule outside `@layer`, also inside the conditional at-rules.

## Hashed foreign class

**What breaks** - A class a `*.module.css` file does not own (the root box, `.wb-portal`, React Flow's `.react-flow__*`, Ace's `.ace_*`, react-day-picker's `.rdp-*`) written without `:global(…)` is hashed by CSS modules like any other class, so the built selector names a class no element has and the rule matches nothing. The area target lost its `display: contents` this way (`:where(.workflow-builder-root) .target`) and header plugin buttons stacked vertically.

**Why it is silent** - The rule is valid and even carries a prefix (the scope plugin does not recognise the hashed root class and adds one), so the checker's prefix rule is satisfied.

**How to spot it** - Search built selectors for `._workflow-builder-root`, `._wb-`, `._react-flow`, `._ace_`, `._rdp-`. In source, every foreign class inside a `*.module.css` must sit in `:global(…)`; CSS modules runs before `postcss-scope-prefix`, so the plugin then sees the plain class.

**Automated?** - Yes, in every checked dist. `Hashed foreign class` checks every rule outside `@layer`, also inside the conditional at-rules.

## Painting rule inside `@layer`

**What breaks** - A styling rule inside `@layer wb-ui.base` loses to every unlayered host rule regardless of specificity, so a host reset restyles the editor again.

**Why it is silent** - Layer precedence picks the winner without any error.

**How to spot it** - `@layer wb-ui.base` should hold only variable-only rules and `@font-face`. The layer exists so a consumer's `.workflow-builder-root { --wb-public-… }` override beats the shipped defaults; anything that paints belongs outside it, prefixed.

**Automated?** - Yes, in every checked dist. `Painting rule inside @layer` checks every rule inside a layer block, also inside `@media` / `@supports`.

## Missing leading layer order

**What breaks** - Layers registered later outrank earlier ones. If `wb-ui.base` is first named after a consumer's own layers, the shipped variable defaults beat the consumer's layered overrides.

**Why it is silent** - Later order statements remain valid but cannot change the order fixed by the first layer name the browser encountered.

**How to spot it** - Open each dist stylesheet and compare its first node with `src/styles/layers.css`.

**Automated?** - Yes. `Missing leading layer order` performs that comparison for every checked file.

## Unknown layer name

**What breaks** - A typo such as `wb-ui.bases`, or a leftover `ui.component`, creates a new layer after `wb-ui.base`, so its rules silently outrank the shipped defaults while still losing, being layered, to every unlayered host reset.

**Why it is silent** - CSS permits new layer names at any time and appends them to the existing order.

**How to spot it** - Search dist for `@layer` and compare every comma-separated name with the names in `src/styles/layers.css`.

**Automated?** - Yes. `Unknown layer name` checks every `@layer` at-rule.

## Unsanctioned variable namespace

**What breaks** - A misspelled or legacy shared variable no longer connects a definition to its consumers, leaving a component unstyled or stuck on an old value.

**Why it is silent** - Custom property names are author-defined identifiers, so browsers cannot distinguish a typo from a new local variable.

**How to spot it** - Search declarations for the legacy `--ax-` prefix and for `--wb-` properties outside `--wb-ds-`, `--wb-sdk-`, or `--wb-public-`. Unprefixed component-local and third-party properties remain valid. Source Stylelint separately verifies that variable uses resolve and applies the fallback contract from `wb/no-system-token-fallbacks`.

**Automated?** - Yes. `Unsanctioned variable namespace` checks declaration property names without a catalogue of individual variables. It does not inspect custom property names inside `var()` values. This narrowing is safe today because Stylelint's `csstools/value-no-unknown-custom-properties` rule rejects unknown names in source files, and the build does not generate new `var()` references. If a build transform starts rewriting `var()` values, the narrowing is no longer safe and the value check must be restored.

## Built CSS import

**What breaks** - A relative `@import` stops resolving when a consumer copies a stylesheet without preserving the package directory layout. Constructed stylesheets ignore `@import` entirely.

**Why it is silent** - The main stylesheet still parses, and the missing imported rules fail separately or are ignored by the browser.

**How to spot it** - Search every dist stylesheet for `@import`; built output must be self-contained.

**Automated?** - Yes. `Built CSS import` walks `@import` at-rules.

## Missing built URL target

**What breaks** - Fonts, images, or other relative assets return not found after publication, leaving fallback fonts or missing visuals.

**Why it is silent** - The CSS declaration remains valid and the asset request fails independently of the package build.

**How to spot it** - Search declaration values for `url()`, resolve each relative path from its emitted stylesheet, and verify the target is a file inside that dist directory. Data URLs and absolute URLs are outside this check.

**Automated?** - Yes. `Missing built URL target` verifies every relative, non-data declaration URL.

## Mis-scoped public variable default

**What breaks** - A public default on a component selector can outrank a consumer's `.workflow-builder-root` override, so the documented customization appears not to work.

**Why it is silent** - Both declarations and values are valid; selector and layer precedence choose the package default.

**How to spot it** - Inspect every `--wb-public-*` declaration in dist. Every selector in the rule must be the theme attribute itself, `[data-wb-theme]` or `[data-wb-theme='light' | 'dark']`, optionally qualified by an attribute, class, or ID, and the rule must sit inside `@layer wb-ui.base`. That is the element carrying the themed tokens the default reads, and the element a consumer override on `.workflow-builder-root` targets. Component rules should consume public variables rather than redefine them.

**Automated?** - Yes, for this package's dist only. `Mis-scoped public variable default` validates the selector and nearest layer for every public-property declaration. A consumer bundle setting a public variable on a component subtree is not flagged, so that case still needs a human: ask whether the variable is meant to stay consumer-controllable at that level. The SDK's palette sets `--wb-public-node-width` this way, so palette entries keep the DS palette width while canvas nodes follow the root value. That scoped override is intended; the same shape elsewhere would be worth questioning.

## Default on `:root`

**What breaks** - A `--wb-public-*` or `--wb-sdk-*` default declared on `:root` resolves its `var(--wb-ds-…)` value on `<html>`, where the themed tokens do not exist, so the variable is invalid and the component loses that color, radius, or size.

**Why it is silent** - A custom property is resolved on the element that declares it; an unresolvable reference makes it invalid at computed-value time without any error.

**How to spot it** - Search dist for `--wb-public-` and `--wb-sdk-` declarations under a `:root` selector. Sources write public and SDK defaults on `[data-wb-theme]` themselves; `:root` is for design tokens only. The defaults plugin only wraps blocks in the layer and never changes their selector.

**Automated?** - Yes, in every checked dist. `Default on :root cannot resolve themed tokens` flags any such declaration.

## Design token moved off `:root`

**What breaks** - Primitive and Canvas tokens (`--wb-ds-*` without a theme) leave `:root`, so anything resolving them by inheritance outside the editor root, or before the theme attribute is set, loses its value.

**Why it is silent** - The tokens still exist inside the editor, so most of the UI looks right.

**How to spot it** - Search dist for `--wb-ds-` declarations under a bare `[data-wb-theme]` selector. Themed tokens always carry a value (`[data-wb-theme='light' | 'dark']`); the bare attribute is the defaults plugin's rewrite target, so a token there means the plugin rewrote a token block. The plugin skips any block that declares `--wb-ds-*`.

**Automated?** - Yes, in every checked dist. `Design token moved off :root` flags any such declaration.

## Broken package export target

**What breaks** - A documented package import resolves to a missing file, so the consumer's bundler fails before rendering.

**Why it is silent** - Vite can build files that are not correctly exposed by the final `package.json` export map.

**How to spot it** - Compare package exports with dist and inspect conditional exports, file types, and package entry points rather than checking only CSS strings.

**Automated?** - Yes. The `publint` package script validates export targets and the broader published package surface.

## Incorrect built handle geometry

**What breaks** - The default canvas port renders larger than its designed 8px outer size when a third-party handle minimum overrides its 4px content size plus 2px border on each side.

**Why it is silent** - With `box-sizing: content-box`, `min-width` and `min-height` constrain the content box, so xyflow's 5px minimum produces a 9px outer size even though the declared width and height remain 4px.

**How to spot it** - Inspect the built base `.react-flow__handle` rule and confirm its width, height, border, and `box-sizing` geometry is accompanied by `min-width: 0` and `min-height: 0`. In a running app, `offsetWidth` of a resting `.react-flow__handle` must read 8 at any zoom.

**Automated?** - No. A dist check existed briefly and was dropped: it matched every rule ending in ` .react-flow__handle`, so any later state rule on the bare handle would have failed it without touching geometry, and exact-string matching against minified output was fragile. The source rule carries a comment; the geometry is covered by the manual pass.

## Missing entry-chunk font faces

**What breaks** - Importing the root JavaScript barrel omits bundled font declarations, so text renders in fallback fonts unless a consumer separately imports `fonts.css`.

**Why it is silent** - JavaScript and component CSS still load; only the bundle chunking path loses the generated `@font-face` rules.

**How to spot it** - Compare every `@font-face` block in `dist/fonts.css` with the root entry chunk stylesheet, including the entry chunk's rewritten asset-relative URLs.

**Automated?** - Yes. `combine-css-bundle.spec.mts` tests that the bundle finalizer copies every generated face into the entry chunk.

## Font subsetting and flash of unstyled text

**What breaks** - Some text starts in a fallback font and switches after a font asset arrives, causing a flash of unstyled text (FOUT), layout movement, or mixed-looking labels.

**Why it is silent** - `font-display: swap` deliberately renders fallback text while a matching face downloads. Inlined Poppins latin faces at weights 400 and 600 cover `U+0000-00FF` plus listed typographic characters, so Latin-1 accents are inline. Polish diacritics such as `Ą` (`U+0104`) live in `latin-ext` and are fetched. Other Poppins weights and Inter are fetched even for ASCII text. "Non-ASCII" is therefore not the subset boundary.

**How to spot it** - Inspect `dist/fonts.css` for each face's weight, `unicode-range`, and data versus relative URL. Test representative Latin-1 and Polish text with the network cache disabled, then review font requests and layout shifts.

**Automated?** - No. The build can verify emitted subsets and files, but it cannot decide which characters and weights a product will render or whether its FOUT is acceptable.

## Content Security Policy font blocking

**What breaks** - Fonts are blocked, so all text remains in fallback families even though the assets exist and their URLs resolve.

**Why it is silent** - The package build has no access to the consumer's Content Security Policy (CSP); browsers report the violation only at runtime.

**How to spot it** - Check browser console CSP violations and network requests. `font-src` must allow `data:` for inline faces and `'self'` or the serving origin for fetched files. If `font-src` is absent, the browser falls back to `default-src`, which must allow the same sources.

**Automated?** - No. The effective policy belongs to the consuming deployment, not the package dist.

## Documented public variable absent from dist

**What breaks** - A consumer sets a documented `--wb-public-*` variable but nothing changes because the package never ships a definition or use for it.

**Why it is silent** - Unknown custom properties are valid, and the built-CSS script intentionally has no hardcoded snapshot of public variable names.

**How to spot it** - Compare public-variable documentation with declarations and `var()` uses in dist. Review removals and renames as public API changes.

**Automated?** - No. The current documentation is prose rather than a machine-readable source of truth. If this becomes automated, derive names from the documented variable table instead of adding literals to the built-CSS script.

## Primitive token used where a role belongs

**What breaks** - A color stops adapting between themes, producing a low-contrast state even though the token resolves. In one template-tile hover, `--wb-ds-colors-acc1-500` had the same value in both themes and rendered at 2.51:1 against the dark surface. The fix used the `canvas/node/stroke-hover` role, emitted as `--wb-ds-canvas-node-stroke-hover`, which resolves to `acc1-500` in light and `acc1-400` in dark.

**Why it is silent** - Primitive and role tokens are both valid CSS variables in sanctioned namespaces; only design intent distinguishes them.

**How to spot it** - Review state colors in every theme, inspect the token source in `packages/tokens/tokens.json`, and question direct color primitives where a semantic role exists. Verify contrast on the actual surface.

**Automated?** - No. Built CSS cannot infer whether a primitive is intentional or which semantic role matches a design use.

## Typography metrics copied instead of composed

**What breaks** - Text initially matches a typography role but drifts when the role's family, size, weight, line height, or letter spacing changes.

**Why it is silent** - Copied declarations are valid and can render identically at review time while losing the shared role contract.

**How to spot it** - In CSS modules, prefer `composes: wb-text-... from global` and inspect nearby copied typography metrics. Review exceptions where a component intentionally diverges from every defined role.

**Automated?** - No. `typography-composes.spec.mts` verifies that composed role names exist, but it cannot decide whether an arbitrary group of copied metrics was intended to represent a role.
