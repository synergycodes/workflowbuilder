---
title: Theming
description: Customise the editor's visual style — background, tokens, and typography — via CSS variables.
sidebar:
  order: 5
---

The aggregated `style.css` ships with the SDK's default visual layer. Override CSS custom properties on `.workflow-builder-root`, the editor's element. The container the editor's popups (Modal, Menu, Tooltip, Select, DatePicker) render in carries the same class, so one block reaches them too.

Overrides on `:root` are ignored for public variables and themed tokens; only tokens the design system itself declares on `:root` (primitives such as `--wb-ds-colors-*` and `--wb-ds-space-*`, canvas geometry) work there. Keep primitive overrides on `:root`: the canvas geometry tokens read the spacing, size and radius primitives there, so a primitive set on `.workflow-builder-root` does not reach node and edge geometry. CSS variables inherit through the DOM, not the React tree: custom layouts passed as Root children inherit the overrides, but portals created by host or plugin code outside the editor do not. To theme the editor from your own variables, see the bridge example in [Upgrade to 4.0](/get-started/upgrade-to-4/#move-variable-overrides-to-workflow-builder-root).

## Typography

Built-in text uses bundled type styles. `wb-text-code` uses Inter for token names and IDs, while `wb-text-code-mono` uses a fixed-width system stack. `style.css` inlines Poppins latin 400 and 600 and references the remaining Poppins and Inter faces in the adjacent `assets` directory. Preserve that `dist` layout when copying the stylesheet. If a Content Security Policy (CSP) exists, allow both `data:` and `'self'` or the origin serving those assets in `font-src`, or in `default-src` when `font-src` is absent. No external font content delivery network (CDN) is contacted at runtime, so the SDK still works behind consent controls and in air-gapped deployments.

Other weights, Inter, and non-ASCII glyphs use `font-display: swap` assets. They can briefly appear in the fallback font while the matching file loads; preload the relevant `.woff2` files when that flash of unstyled text (FOUT) is unacceptable.

`--wb-public-font-family` controls the builder root and every Poppins-backed type role. The proportional `wb-text-code` role remains Inter. `--wb-public-font-family-mono` controls `wb-text-code-mono` and the syntax editor:

```css
.workflow-builder-root {
  --wb-public-font-family: 'Inter', system-ui, -apple-system, sans-serif;
  --wb-public-font-family-mono: 'JetBrains Mono', ui-monospace, monospace;
}
```

Provide any replacement font yourself via `@font-face`, `@fontsource/<font>`, or an equivalent local source.

## Layout spacing

`--wb-public-layout-spacing` sets the default layout's outer spacing: the gap between the canvas edge and the header and side panels, and between the header and the panels (default `0.75rem`). It takes a CSS length with a unit: write `0px`, not `0`, since a unitless `0` breaks `calc()`. Read it in your own overlays inside the editor to keep them on the same grid:

```css
.workflow-builder-root {
  --wb-public-layout-spacing: 1rem;
}

.my-bottom-panel {
  position: fixed;
  bottom: var(--wb-public-layout-spacing);
}
```

Custom layouts passed as `Root` children do not use it unless they read it themselves.

**Since 4.1.** The editor header writes `--wb-public-editor-header-bottom` on the `Root` element: the distance from the top of the editor to the bottom edge of the header, updated when the header wraps to two rows. Read it to place an overlay under the header; setting it moves nothing. It excludes the spacing below the header and is `0px` in a layout without the header or while the header is hidden:

```css
.my-run-panel {
  position: absolute;
  top: calc(var(--wb-public-editor-header-bottom) + var(--wb-public-layout-spacing));
}
```

The value is measured from the top of the `Root` element, which is positioned, so an overlay passed as a `Root` child with `position: absolute` lines up with it. A `position: fixed` overlay lines up only when the editor starts at the top of the page.

## Snackbar position

Snackbars stack at the bottom centre of the viewport. `--wb-public-snackbar-offset-bottom` takes a CSS length, such as `120px`: the distance from the viewport bottom to the lowest snackbar (default `20px`). A stack too tall for the space above that distance stays on screen, pinned 20px below the viewport top, and overlaps what is beneath it. To keep snackbars clear of a docked panel, measure the panel against the viewport, update the value when the panel resizes, and remove it to restore the default. Set it with a rule on `.workflow-builder-root`, not on `:root` or `<html>`: snackbars render in the editor's popup container, which carries the default itself, so only a rule matching that class overrides it. The example assumes a panel pinned to the viewport bottom; one that moves without resizing needs its own trigger:

```ts
const GAP = 12; // space between the panel and the lowest snackbar
const style = document.head.appendChild(document.createElement('style'));
const update = () => {
  const offset = window.innerHeight - panel.getBoundingClientRect().top + GAP;
  style.textContent = `.workflow-builder-root { --wb-public-snackbar-offset-bottom: ${offset}px; }`;
};

update();
const observer = new ResizeObserver(update);
observer.observe(panel);

// When the panel goes away:
observer.disconnect();
style.remove();
```

## Canvas grid

`--wb-public-canvas-grid-color` sets the colour of the canvas dot grid (default: the design system's canvas dots colour). Set it to `transparent` to hide the grid; the canvas background, `--wb-public-background-color`, stays:

```css
.workflow-builder-root {
  --wb-public-canvas-grid-color: transparent;
}
```

## Other tokens

The supported customization contract uses `--wb-public-*` for SDK controls and component overrides. Generated design tokens from `@workflowbuilder/ui` use `--wb-ds-*`; `--wb-sdk-*` is reserved for private SDK implementation details. See [Design System & Customization](/overview/features/design-system-and-customization/) for the full token map.

For the migration from `--ax-*`, see the [3.0 upgrade guide](/get-started/upgrade-to-3/).
