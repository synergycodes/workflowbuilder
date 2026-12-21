# Changelog

## [2.0.0] - 2026-12-10

Upgrading from 1.x: the [Upgrade to 4.0 guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#ui-library) covers every breaking change below.

### Added

- Add `NodeFooter`, a status message with up to two actions at the bottom of a node, and the `NodePanel.Footer` part that holds it below the content. Six run status presets gain a `footer` with the design-system message, for example `<NodeFooter {...runStatusPresets.failed.footer} />`.
- `NodeIcon` takes an optional `accent` that tints its container and colors the glyph: `'blue' | 'green' | 'orange' | 'violet' | 'gray' | 'violet-gradient'`, or a custom name read from `--wb-public-node-icon-color-<name>` and `--wb-public-node-icon-container-background-color-<name>`; `NodeIconAccent` is exported. The new `--wb-public-node-icon-glyph-size` sets the glyph through `font-size`.
- New `EdgeEndpointMarker` and the `EdgeEndpoint` type (`arrow`, `circle`, `none`) draw the design-system terminator of an edge in the colour of its path, or in the default edge colour when given no `style`.
- `useEdgeStyle` takes `runState` (`pending`, `running`, `completed`, `outOfRun`), `tone` (`EDGE_RUN_TONES` or a custom name, the colour of that run state, ignored without `runState`) and `lineType` (`solid`, `dashed`), styled through the new `--wb-public-edge-run-status-stroke-<tone>`, `--wb-public-edge-dash-*` and `--wb-public-edge-animation-running` variables.
- `Icon` renders icon data in the Iconify format (`IconData`, as exported by `@iconify-icons/*` packages) as an inline SVG sized `1em` in `currentColor`. The components' own icons now use it with data bundled into the package, so `@workflowbuilder/ui` no longer depends on `@phosphor-icons/react`.
- `Menu` accepts a `footer` slot rendered inside the popup below the items.
- `MenuItemProps` gains an optional `id` that keys the row, so two items of one `Menu` may share a `label`. Without an `id` the row is keyed by its `label`, as before.
- New `NodePanel.Overlay` slot and node run status parts `NodeRunRing`, `NodeRunVeil`, `NodeRunProgress`, `NodeRunIndicator` and `NodeRunBadge`, with read-only `runStatusPresets` for the thirteen design-system statuses, the `NODE_RUN_TONES` list and the shared `--wb-public-node-run-status-{stroke,halo,bg,fg}-<tone>` palette. A part also takes a custom tone name: define its variables in CSS, and a missing one falls back to `neutral` (the halo to none). While an Overlay renders, the node container is `position: relative` and node handles sit at `z-index: 1`, so absolutely positioned content inside the node is placed against the container.
- New `BadgeLabel` component, and the new `--wb-public-node-background-color-selected` sets the selected node background.
- Added `variant="secondary"` to `SegmentPicker`: a compact, fit-content picker on a padded inset track that uses the secondary nav-button colours.
- Added the secondary nav-button colour tokens (`--wb-ds-components-nav-button-{bg,icon}-secondary-*`) for light and dark themes.

### Changed

- **Breaking.** A held `NavButton`, `Menu.TriggerButton` included, now shows the Pressed look instead of the brand-filled Active look, so a click no longer flashes Active. `--wb-public-nav-button-background-color-active` and `--wb-public-nav-button-color-active` are removed: restyle the held state with `--wb-public-nav-button-background-color-pressed` and `--wb-public-nav-button-color-pressed`.
- **Breaking.** Canvas nodes are 258px wide, with an inset stroke and an icon tile without a visible border. The node width is `16.125rem`, so it now scales with the root font size.

  Migration:
  - `--wb-public-node-padding` now sets only the horizontal body padding and `--wb-public-node-gap` only the gap between body children; the new `--wb-public-node-body-padding-block` sets the vertical body padding. The header no longer follows them: set its padding and gap with the new `--wb-public-node-header-padding-block`, `--wb-public-node-header-padding-inline` and `--wb-public-node-header-gap`, which also keep the header ports centred when set on `NodePanel.Root` or an ancestor.
  - The node stroke is an inset `outline` instead of a `border`, so the node keeps its size. A rule that set `border` or `border-color` on the node no longer changes the stroke; set `outline-color` instead.

- **Breaking.** Boolean props name the state without an `is` prefix: rename `Button`'s `isLoading` to `loading`, `NavButton`'s `isSelected` to `selected`, `EdgeLabel`'s and `useEdgeStyle`'s `isHovered` to `hovered`, `NodePanel.Content`/`Handles`'s `isVisible` to `visible`, and `NodeAsPortWrapper`'s `isConnecting` to `connecting`. Props that repeated another one are gone: `Input`, `TextArea`, `Select` and `DatePicker` take `required` instead of `isRequired` (it also adds the label marker), `Select` and `DatePicker` take `state="critical"` instead of `error`, and `Snackbar` shows its close button whenever `onClose` is set, so drop `close` and leave `onClose` out to hide the button.
- **Breaking.** The Chip color tokens come in `bg` / `fg` pairs: `--wb-ds-components-chips-solid` is now `--wb-ds-components-chips-bg-solid`, `--wb-ds-components-chips-solid-text` is now `--wb-ds-components-chips-fg-solid`, and `--wb-ds-components-chips-inset-outline` is now `--wb-ds-components-chips-fg-outline`. A `var()` of an old name resolves to nothing, so rename your overrides.
- **Breaking.** The icons inside `@workflowbuilder/ui` components take their color from CSS `color`: a `fill` rule on their `svg` no longer reaches the shapes. Tint them through `color` instead.
- **Breaking.** A `Menu` item renders as a radio item only when it defines `selected`. Before, one item with `selected` made every item of the menu a radio item. Give every item of a selectable group `selected`, `true` or `false`.
- **Breaking.** `NodeIcon` is 36px with an 18px glyph (46px and 24px before). Render the icon inside `NodeIcon` sized in `em`, for example the library's `Icon`, otherwise it keeps its own size and the header ports are not centred on it. `--wb-public-node-icon-padding` defaults to 9px (`0.5625rem`) and now includes the 1px tile border; add 1px to a custom value to keep the old size. `--wb-public-node-icon-container-border-color` now colors the tile border only while the icon is disabled; otherwise the 1px border is transparent.
- **Breaking.** `Accordion`, `Collapsible` and `Tooltip` name their open state `open`, `defaultOpen` and `onOpenChange(open)`, as Base UI does: rename `Accordion`'s `isOpen` and `onToggleOpen`, `Collapsible`'s `isExpanded`, `defaultExpanded` and `onToggle`, and `Tooltip`'s `initialOpen`. Defaults are unchanged: `Accordion` starts open, `Collapsible` closed.
- **Breaking.** `shape` is now the geometry and `variant` the style, as on `Button`: on `NavButton` and `Menu.TriggerButton` replace `variant="round"` with `shape="round"` and drop `variant="square"`, which is the default `shape` (`variant` and `NAV_BUTTON_VARIANTS` now hold `'default' | 'plain'`, and the new `NavButtonShape` / `NAV_BUTTON_SHAPES` hold `'square' | 'round'`), and on `SegmentPicker` replace `shape="circle"` with `shape="round"`. `--wb-public-segment-picker-circle-border-radius` keeps its name and styles `shape="round"`.
- **Breaking.** Every size uses one scale of short codes, `xxxs | xxs | xs | s | m | l | xl`, and the prop is always `size`: replace `'extra-large'`, `'large'`, `'medium'`, `'small'`, `'extra-small'`, `'xx-small'` and `'xxx-small'` with `'xl'`, `'l'`, `'m'`, `'s'`, `'xs'`, `'xxs'` and `'xxxs'` (this covers `SIZES`, `Size`, `ItemSize`, `SelectorSize`, `EdgeLabelSize`, `EDGE_LABEL_SIZES`, `Avatar` and `SegmentPicker`), rename `DatePicker`'s `inputSize` to `size`, use `size="m" | "l"` on `Modal` instead of `"regular" | "large"`, and drop `size` from `MenuItemProps` (`Menu` sizes its rows). `Avatar` takes only `s`, `m`, `l` and `xl`. Defaults are unchanged (`m`, `Avatar` `xl`). Public CSS variables keep their size words, for example `--wb-public-checkbox-size-extra-small` styles `size="xs"`. `ITEM_SIZES` and `SELECTOR_SIZES` list the values of `ItemSize` and `SelectorSize`.
- **Breaking.** `Snackbar` and `Status` take `tone` with the design system's values: on `Snackbar` replace `variant` with `tone` and `'error'` with `'critical'` (`SnackbarType` and `SnackbarVariant` are gone; use the `SnackbarTone` union or `SNACKBAR_TONES`), and on `Status` replace `status="invalid"` with `tone="critical"` (`ValidationStatus` is now `StatusTone`). The CSS variables keep their names: `--wb-public-snackbar-error-*` styles `tone="critical"` and `--wb-public-status-invalid-*` styles `Status`.
- **Breaking.** Controls that report a value use Base UI's handler names, so an old handler stops compiling instead of receiving its arguments swapped: `Select` and `SegmentPicker` take `onValueChange(value, event)` instead of `onChange(event, value)`, `DatePicker` takes `onValueChange(value)` instead of `onChange(value)`, and `Switch` and `IconSwitch` take `onCheckedChange(checked, event)` instead of `onChange(checked, event)`. Checkbox, Radio, Input and TextArea keep the native `onChange(event)`.
- **Breaking.** Edges are 1 px in every state and `--wb-public-edge-stroke-width-select` is gone; set `--wb-public-edge-stroke-width` for a thicker line.
- **Breaking.** Component rules are no longer in a cascade layer: they are scoped to `.workflow-builder-root` at build time with enough weight to beat host resets (Bootstrap's reboot, Tailwind's preflight, `@tailwindcss/forms`, classless CSS), and `PortalContainerProvider` / `usePortalContainer` render popups and overlays inside a themed container. The date picker's selected and today's dates are readable in both themes.

  Migration: wrap standalone components in `.workflow-builder-root` with `data-wb-theme` (the wrapper paints the theme's surface and text colour; `--wb-public-root-background-color` and `--wb-public-root-color` change that); move `--wb-*` overrides from `:root` to `.workflow-builder-root`, except primitive tokens such as `--wb-ds-space-*`, which stay on `:root`; the defaults layer is now `wb-ui.base`, so rename any `ui.base` / `ui.component` in your own `@layer` statements. See the [Upgrade to 4.0 guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/).

- Design tokens update: node header, body and row spacing changes, Dark text colors for critical, success, warning and action and Dark icon colors for critical, success and warning move to stronger steps of their scales, and new `--wb-ds-*` tokens cover text field hover, badge, run status, code and node icon tiles. In Dark, the node outline moves from gray-600 to gray-650.
- Design tokens update: the outline Chip, the Snackbar borders and the Dark edge strokes use new colors.
- `Button` in sizes `s` and `xs` shows 14px icons (18px and 16px before), as in the design system. To keep the previous icons, set `--wb-public-icon-size-s: var(--wb-ds-size-225)` and `--wb-public-icon-size-xs: var(--wb-ds-size-200)` on `.workflow-builder-root`.
- Updated the warning, critical and success badge colours on canvas nodes.
- `Input`, `Select` and `DatePicker` use the Body text styles and no longer crop the bottom of letters such as g, p and y. Their height is now exact (42, 36, 32 and 28px), so an `Input` or a `Select` is 2–4px lower: `--wb-public-input-height-*` sets the height instead of a minimum, and the vertical part of `--wb-public-input-padding-*` no longer adds to it.
- Menu and Select popups get a 1px `--wb-ds-ui-stroke-subtle` border, themeable through the new `--wb-public-list-box-border-color` variable. The Date Picker dropdown defaults change: `--wb-public-date-picker-dropdown-border-color` is now `--wb-ds-ui-stroke-subtle` and `--wb-public-date-picker-dropdown-box-shadow` uses the `--wb-ds-shadow-ui-m-*` tokens.
- Input, Text area, Select and Date Picker trigger borders get stronger on hover (`--wb-ds-components-text-field-stroke-hover`, overridable for Select via the new `--wb-public-select-button-border-color-hover`); the Date Picker trigger reads `--wb-public-input-root-border-color-hover`, so an override of it now also restyles the Date Picker; focus, error, disabled and read-only states keep their own border. A `Select` or `DatePicker` with `state="critical"` now draws the full error appearance (border, background and text color), as `error` did in 1.0.0.

### Removed

- **Breaking.** `Accordion` no longer accepts `icon`. The component never rendered it, so remove the prop.
- **Breaking.** `--wb-ds-canvas-edge-stroke-bold` and `--wb-ds-canvas-edge-stroke-critical` are removed, and `--wb-ds-canvas-edge-stroke-regular` is 1px instead of 2px, so an edge label's border is 1px, also when selected (2px and 3px before). Use `var(--wb-ds-size-37)` (3px) for the bold stroke, `var(--wb-ds-size-25)` (2px) for the previous regular one, and `var(--wb-ds-colors-red-500)` in Light or `var(--wb-ds-colors-red-400)` in Dark for the critical stroke; set `--wb-public-edge-label-border-size` and `--wb-public-edge-label-border-size-selected` to keep the previous label borders.

### Fixed

- The `NodeDescription` subtitle no longer crops the bottom of letters such as g, p and y.
- The Date Picker trigger shows a focus ring when reached with the keyboard, like Select, coloured by the new `--wb-public-date-picker-focus-ring-color` variable.
- Types now resolve under `moduleResolution` `node16` and `nodenext`, for the root and every subpath export.
- An icon-only `NavButton` now uses its `tooltip` as the `aria-label` when no `aria-label` is provided.
- `Select` and `DatePicker` with `state="read-only"` no longer open, as with `readOnly`. `Select` no longer calls `onValueChange` when the current value is picked again. A controlled `Accordion` no longer changes the state it returns to once `open` is released.

## [1.0.0] - 2026-10-02

First release of `@workflowbuilder/ui`: an accessible, themeable React
component library built on [Base UI](https://base-ui.com/), plus diagram
building blocks (node and edge parts). It is the styled layer behind the
Workflow Builder SDK.

The library was previously published as
[`@synergycodes/overflow-ui`](https://www.npmjs.com/package/@synergycodes/overflow-ui);
it moved into the Workflow Builder monorepo and was rebuilt on Base UI. Its
prior history lives in the old package's
[changelog](https://github.com/synergycodes/overflow-ui/blob/main/packages/ui/CHANGELOG.md).

### Highlights

- **Components**: Button, Input, TextArea, Select, Menu, Modal, Tooltip, Switch,
  IconSwitch, Checkbox, RadioButton, SegmentPicker, DatePicker, Accordion,
  Avatar, Snackbar, Status, Separator, plus the NodePanel / NodeIcon /
  NodeDescription / EdgeLabel diagram primitives.
- **Theming** via `--wb-ds-*` design tokens and `--wb-public-*` component overrides,
  isolated in cascade layers
  (`@layer ui.base, ui.component`) so app styles win without `!important` and
  components retheme cleanly.
- **Multi-entry build** with per-component subpath exports
  (`@workflowbuilder/ui/<component>`). Importing from the package root injects
  the component styles, the reset and typography; add `@workflowbuilder/ui/tokens.css`
  once for the design tokens. Subpath imports inject only that component's CSS. Every
  built stylesheet carries the `@layer` order statement, so import order never
  affects the cascade; add `@workflowbuilder/ui/styles.css` once if you also
  want the global reset and typography.
- **Dependencies**: `react` / `react-dom` are the only peer dependencies.
  `@base-ui/react` (pinned to `1.7.0`), `@phosphor-icons/react` and
  `react-textarea-autosize` are regular dependencies; `date-fns`,
  `react-day-picker` and `clsx` are bundled into the package output.

### Migrating from `@synergycodes/overflow-ui`

The library was rebuilt on Base UI (the previous MUI / Mantine / Emotion /
Floating UI stack is gone), so several public APIs changed:

- **Menu**: `onOpenChange` is `(open: boolean, event?: Event)`; the MUI
  `slotProps` / passthrough surface is removed.
- **Select**: `onChange` is `(event, value)`.
- **Switch**: `onChange` is `(checked: boolean, event: Event)`; the redundant
  `styles` prop is removed - use `className`.
- **SegmentPicker**: `onChange` is
  `(event: React.MouseEvent<HTMLButtonElement>, value: string)`.
- **DatePicker**: rebuilt on `react-day-picker` + `date-fns`. The prop surface
  is curated (`value`, `defaultValue`, `type`, `valueFormat`, `placeholder`,
  `error`, `state`, `inputSize`, `disabled`, `readOnly`, `label`, `helperText`,
  `isRequired`, `minDate`, `maxDate`, `onChange`, `id`, `className`, `aria-label`,
  `aria-labelledby`). `valueFormat` uses `date-fns` tokens; the legacy dayjs
  `DD/MM/YYYY` default is accepted and converted.
- **Modal**: `className` and forwarded HTML attributes apply to the root element.
- **shape** prop: `Button` takes `'default' | 'square' | 'round'`, `SegmentPicker`
  takes `'default' | 'circle'` (pass `'default'`, not `''`).

[2.0.0]: https://www.npmjs.com/package/@workflowbuilder/ui/v/2.0.0
[1.0.0]: https://www.npmjs.com/package/@workflowbuilder/ui/v/1.0.0
