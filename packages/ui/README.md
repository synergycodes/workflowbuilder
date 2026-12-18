# @workflowbuilder/ui

Workflow Builder's component library: accessible, themeable React UI primitives - button, input, select, modal, menu, date picker, switch, tooltip, and more - built on [Base UI](https://base-ui.com), plus diagram building blocks (node and edge parts) for visual editors.

Developed and maintained by **[Synergy Codes](https://www.synergycodes.com/)**.

Moving from 1.x to 2.0? See the [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#ui-library), which covers `@workflowbuilder/ui` 2.0.0 too.

## Quick Start: 3-Minute Guide

### 📦 Installation

Use one of the commands below to add **`@workflowbuilder/ui`** to your project:

```bash
npm install @workflowbuilder/ui
```

```bash
pnpm add @workflowbuilder/ui
```

```bash
yarn add @workflowbuilder/ui
```

> **Peers &amp; dependencies.** The only peer dependencies are `react` and
> `react-dom` (bring your own). `@base-ui/react` (pinned to `1.9.0`) is a regular
> dependency, so it installs automatically — no need to add it yourself. The
> component dependencies `date-fns`, `react-day-picker`, `clsx` and the icon data
> from `@iconify-icons/ph` are bundled into the package; `react-textarea-autosize`
> and `@base-ui/react` are regular dependencies resolved from your `node_modules`.

### 🎨 Import styles

Import components from the package root (the recommended default). Their styles,
including the layer order and typography, are injected automatically, so you only
need to add the design tokens:

```css
@import '@workflowbuilder/ui/tokens.css';
```

```tsx
import '@workflowbuilder/ui/tokens.css';
```

> **Subpath imports.** You can also import a single component directly, e.g.
> `import { DatePicker } from '@workflowbuilder/ui/date-picker'`. That
> injects only the component's own CSS. Every stylesheet carries the cascade
> layer order, so import order doesn't matter. Add
> `import '@workflowbuilder/ui/styles.css'` once: it is required with subpath
> imports, because it carries the fonts, the typography classes and the shared
> variables the components use. Without it, fields fall back to the browser's
> font and transitions do not run.

### 🎛️ Apply the Theme

Wrap the components in an element that carries the `workflow-builder-root` class and the
`data-wb-theme` attribute (`light` or `dark`), both on the same element. The theme tokens and
component defaults are declared there, so no styles are applied to your `<html>` (only the
primitive `--wb-ds-*` token variables are declared on `:root`), and the wrapper paints the
theme's base surface, text colour and font so the components read correctly on any host page:

```html
<div class="workflow-builder-root" data-wb-theme="light">…</div>
```

When the wrapper is an element with a look of its own (a sidebar, a card), keep that look by
setting `--wb-public-root-background-color` and `--wb-public-root-color` on it, for example
`transparent` and `inherit`; the components inside keep their own tokens.

Popups (Select, Menu, Tooltip, DatePicker, Modal) render into `document.body` unless you wrap the
components in `PortalContainerProvider`. Its `container` prop is an element that carries the same
class and attribute; while it is `null` the popups wait for it instead of using `document.body`:

```tsx
import { PortalContainerProvider } from '@workflowbuilder/ui';
import { type ReactNode, useState } from 'react';

export function Panel({ children }: { children: ReactNode }) {
  const [popups, setPopups] = useState<HTMLDivElement | null>(null);

  return (
    <>
      <div ref={setPopups} className="workflow-builder-root" data-wb-theme="light" />
      <div className="workflow-builder-root" data-wb-theme="light">
        <PortalContainerProvider container={popups}>{children}</PortalContainerProvider>
      </div>
    </>
  );
}
```

Your own `createPortal` calls inside the provider can read the same element with `usePortalContainer()`.

### 🧱 Use components

```tsx
import { Input } from '@workflowbuilder/ui';

// …

<Input value={value} onChange={onChange} />;
```

## Overview

Forget cobbling together UI kits with diagram libraries. `@workflowbuilder/ui` provides a unified set of designed, ready-to-use components: buttons, inputs, accordions, node templates, and more — all built to work seamlessly together.

## Features

- Unified Component System: Seamlessly integrated UI and diagram components
- Ready-to-use Components: Comprehensive set of pre-built components
- Token-based Customization: Easy theming through CSS variables
- Developer-friendly: Focus on developer experience and productivity
- React Flow Compatible: Perfect for React Flow users with pre-built node templates that match React Flow's styling

## Customization

`@workflowbuilder/ui` styles components with generated `--wb-ds-*` design tokens and exposes hand-authored `--wb-public-*` CSS variables for component-level customization. `--wb-ds-*` names are generated from the design tokens and are not part of the supported contract: they can change in a minor release. `--wb-public-*` is the contract.

Override on `.workflow-builder-root`, the element that carries `data-wb-theme`. An override on `:root`
does not apply, because the defaults are declared on that element itself. Primitive tokens
(`--wb-ds-colors-*`, `--wb-ds-space-*`, `--wb-ds-size-*`, `--wb-ds-radius-*`, …) are the exception:
they are declared on `:root` and the canvas tokens read them there, so override them on `:root`.

Override a generated design token:

```css
.workflow-builder-root {
  --wb-ds-ui-bg-base: #40ba12;
}
```

Or scope a public override to one component:

```css
.workflow-builder-root {
  --wb-public-date-picker-dropdown-background: #40ba12;
}
```

### How the styles are scoped

Every component rule starts with `:is(#\#, .workflow-builder-root)`, so it applies only inside
the wrapper and carries the weight of one id selector. Page-wide resets such as
`button { all: unset }` or Bootstrap's reboot do not reach the components. The bundled
react-day-picker stylesheet keeps its own selectors' weight, so a host rule with a class, such as
`.app button { … }`, can still reach the calendar's internals.

Variable defaults and `@font-face` sit in one cascade layer, `@layer wb-ui.base;`, so your
unlayered overrides on `.workflow-builder-root` win whatever the load order.

Variables are the supported way to customize. To override a component rule directly, outweigh
it with an id of your own plus the class written twice, for example
`#app .workflow-builder-root.workflow-builder-root .my-input { … }`, or use `!important`. That
form beats every component rule with up to two classes, in any order, and the SDK's single-class
rules when the components run inside the editor. Component class names are
generated and can change between releases.

## Prop naming

The components follow the same rules, so a prop name means the same thing wherever it appears. New components follow them too. The few exceptions are named under the rule they break.

**Sizes.** The prop is always `size`, on one scale: `xxxs | xxs | xs | s | m | l | xl` (`SIZES`, `Size`). A component's size type lists only the steps it styles, e.g. `ItemSize` is `s | m | l` and `SelectorSize` is `xs | s | m`. `m` is the standard step and the default, with two exceptions that keep the design's default: `Avatar` defaults to `xl` and `NodeFooter` to `s`. A component with a standard and an enlarged form, such as `Modal`, takes `m | l`.

**Booleans.** A boolean prop names the state bare, as HTML and Base UI do: `disabled`, `readOnly`, `required`, `checked`, `open`, `selected`, `loading`, `hovered`, `visible`, `dimmed`. No prop starts with `is` or `has`. One state has one prop: `required` both marks the label and sets the native attribute (`aria-required` on `DatePicker`, whose trigger is a button). The rule covers the props of these components only: SDK state keeps its `is` names (`isReadOnly`, `isPaletteOpen`), and those are not a mistake. A component takes a boolean that is not an HTML attribute out of the props it passes to the element, as `Button` does with `loading` and `NavButton` with `selected`, so it never reaches the DOM.

**Open state.** `open` controls it, `defaultOpen` sets where an uncontrolled component starts, and `onOpenChange(open)` reports a change (`Accordion`, `Collapsible`, `Tooltip`). `Modal` keeps `open` with `onClose`.

**Value handlers.** A control that passes a native input through keeps the native `onChange(event)` (`Input`, `TextArea`, `Checkbox`, `Radio`). A control that reports a value calls `onValueChange(value, event)` (`Select`, `SegmentPicker`; `DatePicker` passes the value alone). `Select` and `SegmentPicker` call it only when the value changes: picking the current one again reports nothing. `DatePicker` reports every pick, the current date included. A toggle calls `onCheckedChange(checked, event)` (`Switch`, `IconSwitch`).

**Tone.** What a message means is `tone`, with the design system's values `default | info | success | warning | critical`; each component takes the ones it styles (`Snackbar` all five, a `Menu` item `default | critical`, `Status` only `critical`). The run-state parts keep their own lists under the same prop: `NODE_RUN_TONES` adds `human`, `neutral` and `inverse`, `EDGE_RUN_TONES` has `active` and `disabled`. A form field's validation and editing state stays `state`, and a button's style stays `variant`. Value sets are string unions, not enums; a set shared across components or iterated over also has an `as const` array, e.g. `SNACKBAR_TONES`.

**Shape.** `shape` is geometry and `variant` is style. Shape values are shared, `default | square | round`, and each component takes the ones it styles (`Button`, `NavButton`, `SegmentPicker`). The two combine: `<NavButton shape="round" variant="plain">` is a transparent round button. One style prop still has another name: a button's `tooltipType` and `Tooltip.Content`'s `tooltipType` pick the tooltip's style.

**Base UI names.** A prop handed straight to Base UI keeps Base UI's name and type.

**CSS variables keep their names.** The `--wb-public-*` variables are not renamed to follow these rules, so a few still carry an older word for a value:

| Variable                                                           | Styles                              |
| ------------------------------------------------------------------ | ----------------------------------- |
| `--wb-public-checkbox-size-extra-small` (and the other size words) | `size="xs"` (and the matching code) |
| `--wb-public-snackbar-error-*`                                     | `Snackbar tone="critical"`          |
| `--wb-public-status-invalid-*`                                     | `Status tone="critical"`            |
| `--wb-public-segment-picker-circle-border-radius`                  | `SegmentPicker shape="round"`       |

# 🛠️ Development

Run these from the monorepo root.

Install dependencies:

```bash
pnpm i
```

Build the library (runs the built-CSS guard afterwards):

```bash
pnpm --filter @workflowbuilder/ui build
```

Rebuild on change while developing:

```bash
pnpm --filter @workflowbuilder/ui dev
```

Run the unit tests:

```bash
pnpm --filter @workflowbuilder/ui test
```

To see components rendered live, start the documentation site with `pnpm dev:docs` and open its UI Library gallery.

### 📣 Important Note on Underlying Technology

> **`@workflowbuilder/ui` is built on top of [Base UI](https://base-ui.com), a headless component library that focuses on accessibility and logic, while leaving the styling up to us.**
>
> Thanks to Base UI, `@workflowbuilder/ui` provides components that are **accessible by default** and **fully customizable** through our design tokens.
>
> The library was previously published as `@synergycodes/overflow-ui` on the now-deprecated [MUI Base](https://v6.mui.com/base-ui/getting-started/) stack. The library was rebuilt on Base UI and moved under the `@workflowbuilder/ui` name; [CHANGELOG.md](https://github.com/synergycodes/workflowbuilder/blob/main/packages/ui/CHANGELOG.md) has what changed in the move.

## Showcase

**[Workflow Builder](https://www.workflowbuilder.io/)** is built with this library: its editor, panels and nodes are these components.

https://www.workflowbuilder.io/
