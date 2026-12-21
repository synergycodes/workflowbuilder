# Changelog

## [4.0.0] - 2026-12-10

Upgrading from 3.x: the [Upgrade to 4.0 guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/) has a section for every breaking change below.

### Added

- Add the `OptionalNodeFooter` slot below the content of every built-in canvas node; decorate it to show a `NodeFooter`. A custom node template renders it inside `NodePanel.Footer`.
- Node definitions take an optional `accent` that colors the node's icon on the canvas and in the palette: `'blue' | 'green' | 'orange' | 'violet' | 'gray' | 'violet-gradient'`, or a custom name backed by `--wb-public-node-icon-*-<name>` variables. It is read by node type and never saved into the diagram; `WorkflowBuilderNodeTemplateProps` gains `accent` and `NodeIconAccent` is exported.
- The new `--wb-public-node-icon-glyph-size` sets the node icon's glyph size, and the AI Agent icon uses the `violet-gradient` accent.
- `…Content` components accept `place: 'after'` to render after the area's built-in controls. In the sidebar headers that content is a second row at the end of the header, under the tabs when the properties panel shows them.
- New `EditorHeaderToolsContent`, `EditorHeaderControlsContent`, `PaletteHeaderContent`, `PaletteFooterContent`, `PropertiesPanelHeaderContent` and `PropertiesPanelFooterContent` render their children in that area of the built-in interface from anywhere under `<WorkflowBuilder.Root>`, including a plugin component and a node's properties form. In the editor header and the footers own content stands before the built-in controls; in the sidebar headers it is a row under the title. An area without content disappears.
- `integration` accepts `autoSave?: boolean` with every strategy. `false` turns off the save after a change, the save on tab close and the save when `<WorkflowBuilder.Root>` unmounts, while the Save button and `actions.save()` still write.
- `builtInControls` on `<WorkflowBuilder.Root>` hides any built-in control by key (`logo`, `folderName`, `workflowName`, `version`, `save`, `cleanUp`, `saveAsPdf`, `publish`, `readOnlyToggle`, `themeToggle`, `languageSelector`, `settings`, `workflowRename`, `export`, `import`, `templates`, `paletteToggle`, `delete`, `propertiesPanelToggle`); every key defaults to `true`. Hiding a control does not block its action or keyboard shortcut. The language selector is now a built-in editor header control rather than a decorator, so own content placed before it through `EditorHeaderControlsContent` renders before it.
- The canvas dot grid's colour follows `--wb-public-canvas-grid-color`, which defaults to `--wb-ds-ui-bg-canvas-dots`; set it to `transparent` to hide the grid.
- New `edgeEndpoint` prop on `<WorkflowBuilder.Root>` (`arrow`, `circle`, or `none` by default, so edges look as before) ends every built-in edge, including the one drawn while connecting, in a terminator at its target, in the colour of the line. `EdgePath`, the `'OptionalEdgePath'` slot and `EnhancedBaseEdge` take `endpoint` to set it for one edge.
- New `EdgePath` and the `'OptionalEdgePath'` slot let a plugin set `runState`, `tone` and `lineType` on built-in and custom edges (the path carries `data-run-state`), and `SelfConnectingEdge` takes `lineType`.
- `useWorkflowBuilderActions()` gains `openTemplates`, `deleteSelection` (the whole selection, with the Delete key's confirmation and undo), `setLanguage`, `setWorkflowName`, and `cleanUp`, `saveAsPdf` and `publish`, which run what `EditorHeaderCleanUp`, `EditorHeaderSaveAsPdf` and `EditorHeaderPublish` supply; the modal openers now also work in a custom layout without the canvas. `deleteSelection`, `setWorkflowName` and `cleanUp` do nothing in read-only mode; `openSettings` is not guarded yet and still opens in read-only mode.
- `useWorkflowBuilderActions()` gains `loadWorkflow(model)`, which replaces the diagram in the editor with a `DiagramModel` of the app's own, the same way the template selector does: nodes snap to the canvas grid, one undo step, the view fits the result if the canvas has mounted, and nothing happens in read-only mode. A loaded template now snaps to the grid set in `reactFlowProps` (`snapToGrid`, `snapGrid`) instead of a fixed 18 px, and templates added through a `getTemplates` plugin snap too.
- New `WorkflowMenuItem` and `PropertiesPanelMenuItem` add an item to the workflow menu and the properties panel menu from anywhere under `<WorkflowBuilder.Root>`; own items follow the built-in ones behind a separator, and an own label may repeat a built-in one. The properties panel gains a menu button whenever it has items.
- Built-in node templates expose three canvas-only slots, `OptionalNodeOverlay`, `OptionalNodeCorner` and `OptionalNodeHeaderEnd`, and the new `WorkflowBuilderDecoratorWrapperProps<Props>` type describes what a `place: 'wrapper'` decorator receives. The validation `Status` moved from the node body into the node corner (`OptionalNodeCorner`), and custom node templates must render the slots, for example with `NodeOverlaySlots`, to show a run status.
- New `useNodeVariables(nodeId, options)` returns the variables a node's controls can reference, the global ones and every ancestor's outputs, filtered by type. `getNodeVariablesSuggestions({ nodeId, sourceHandle })` returns the suggestions one source handle of a node offers, outside React, and `getNodeAncestors(nodeId, edges)` lists every upstream source and handle pair, nearest first.
- `onLoad` on `<WorkflowBuilder.Root>` runs once after the initial load with `{ isEmpty, loadFailed, actions }`, where `actions` is the same object as `useWorkflowBuilderActions()` and is safe to keep after the handler returns; the default opens the template selector for an empty diagram that loaded, and an app can replace it. The template selector no longer opens over a diagram that has just loaded.
- `PaletteGroup`, the group entry of `PaletteItemOrGroup`, is exported.
- `useWorkflowBuilderActions()` gains `togglePalette`, `setPaletteOpen`, `togglePropertiesPanel`, `setPropertiesPanelOpen` and `setPaletteFilter`. The palette filter matches the translated node label and hides empty groups; node definitions, forms and validation are untouched. The properties panel's collapsed state now lives in the editor store.
- The editor's snackbar stack can be moved with `--wb-public-snackbar-offset-bottom`, the distance from the viewport bottom to the lowest snackbar (default 20px), for example to keep snackbars above a docked panel. The default keeps today's position, and a stack too tall for the space above the offset stays on screen.
- New `useWorkflowBuilderState()` reads the state behind the built-in toggles (read-only, theme, language, both sidebars, palette filter, layout direction, workflow name) and behind the editor header's supplied controls (`version`, `isCleanUpPending`, `isCanvasEmpty`, `availableActions`).
- `UISchemaElement`, the type of a single uischema element, is exported for assembling a `UISchema` piecemeal.
- Added a new 'VariableDynamic' control that dynamically builds a control matching the variable's type. It toggles between a regular input and a variable picker limited to variables of the matching type; only a single variable can be set.
- A node's output variables can differ per source handle: `outputSchema` keys a JSON Schema by handle id in `bySourceHandle` and by handle type in `bySourceHandleType` (`settled` for every handle, `error` for handles whose id contains `error`, `success` for the rest). A `$ref` into the same schema (`#/$defs/...`, `#/definitions/...`) is resolved when building suggestions.
- `Shift+1` zooms the canvas to fit every node, next to the existing `Ctrl++` / `Ctrl+-` zoom shortcuts. It fires only while the canvas has focus, like the other canvas shortcuts. `useKeyPress` gains a `withShift` option and also matches `keyCode` against `event.code`, so layout-independent bindings such as `'Digit1'` work.

### Changed

- **Breaking.** Editor header buttons and menu triggers no longer flash the brand-filled Active state while held down: they show Pressed, as in `@workflowbuilder/ui`. `--wb-public-nav-button-background-color-active` and `--wb-public-nav-button-color-active` are removed: restyle the held state with `--wb-public-nav-button-background-color-pressed` and `--wb-public-nav-button-color-pressed`.
- **Breaking.** Built-in node templates draw 258px wide nodes with 30px body rows, and a collapsed node measures as header-only.

  Migration:
  - `--wb-public-node-padding` now sets only the horizontal body padding, not the header, and `--wb-public-node-gap` sets only the gap between body children. Set the vertical body padding with the new `--wb-public-node-body-padding-block`, and the header spacing with `--wb-public-node-header-padding-block`, `--wb-public-node-header-padding-inline` and `--wb-public-node-header-gap` on the node or an ancestor, so the header ports stay centred.
  - Nodes are 258px wide instead of 241px. Palette entries keep 241px: the palette sets its own `--wb-public-node-width`, so a value on `.workflow-builder-root` no longer resizes them.
  - The node stroke is an inset `outline` instead of a `border`, so the node keeps its size. A rule that set `border` or `border-color` on the node no longer changes the stroke; set `outline-color` instead.

- **Breaking.** The `RichText` form element sanitizes its `text` with DOMPurify and keeps only inline formatting (`b`, `strong`, `i`, `em`, `u`, `s`, `code`, `br`) and links (`a` with `href`, `target` and `rel`). Other tags, such as `p`, `ul` or `img`, and every other attribute, such as `class` or `style`, are removed. Split block content into several `RichText` or `Label` elements.
- **Breaking.** Actions from `useWorkflowBuilderActions()` do nothing once their `<WorkflowBuilder.Root>` unmounts, and `save()` then resolves `'error'` without sending data; in 3.0.0 they kept changing the editor store and saving. Call them only while their Root is mounted, and take new actions from the next Root mount.
- **Breaking.** `<WorkflowBuilder.Root>` saves unsaved changes when it unmounts, for example on a route change in a single-page app, as it does on tab close, so an app that discarded edits by unmounting the editor now gets them saved. The save is skipped while another save is still running, so edits made after that save started are not written. Pass `autoSave: false` in `integration` to keep saving manual.
- **Breaking.** Automatic saves, after a change, on tab close and when `<WorkflowBuilder.Root>` unmounts, write only unsaved changes, so an integration no longer receives a save when an untouched editor closes. If your backend relied on that save, call `save()` from `useWorkflowBuilderActions()` where it needs one.
- **Breaking.** The code editor in the Import and Export windows no longer starts an Ace web worker, which a Content Security Policy without `worker-src blob:` reported as a violation: once it first loads, it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors. Set `useWorker: true` on those editors.
- **Breaking.** The save after a change and the save on tab close run from `<WorkflowBuilder.Root>` instead of the Save button, as does the new save when the Root unmounts, so a custom layout without the editor header and an app that replaced the Save button now save automatically too. Pass `autoSave: false` in `integration` to keep saving manual.
- **Breaking.** The Chip color tokens come in `bg` / `fg` pairs: `--wb-ds-components-chips-solid` is now `--wb-ds-components-chips-bg-solid`, `--wb-ds-components-chips-solid-text` is now `--wb-ds-components-chips-fg-solid`, and `--wb-ds-components-chips-inset-outline` is now `--wb-ds-components-chips-fg-outline`. A `var()` of an old name resolves to nothing, so rename your overrides.
- **Breaking.** Export and Import moved from the ⋮ menu to the workflow menu next to the workflow name, and the read-only and theme toggles are a `SegmentPicker` each instead of an `IconSwitch`. Update user guides and UI tests that open Export or Import from the ⋮ menu or look for the toggles as switches.
- **Breaking.** The initial load changes in three ways. A `name` prop no longer counts as diagram data, so an empty diagram with only a name gets the welcome template selector; pass an `onLoad` that does not call `actions.openTemplates()` to keep it closed. Until the initial load finishes, auto-save waits and `save()` resolves `'error'` without sending data; save from `onLoad` or later. With `strategy: 'api'`, a successful load response replaces the `name`, `initialNodes`, `initialEdges` and `layoutDirection` props instead of being laid over them, so a field the response leaves out falls back to its default; the props apply only when the response has no body or the load fails. Return those fields from the load endpoint, or set them in `onLoad` with `setWorkflowName` and `setLayoutDirection`.
- **Breaking.** Node definitions are read once, when `<WorkflowBuilder.Root>` mounts, instead of each time the palette mounts. A layout that mounts `<WorkflowBuilder.Palette />` only after its `nodeTypes` arrive, or that registers a `getPaletteData` decorator after the Root mounted, now shows an empty palette. Mount the Root once the node types are ready, or give it a `key` that changes with them, and register decorators through `plugins`.
- **Breaking.** Node icons are a 36px square with an 18px glyph (46px and 24px before). In custom node templates render the icon inside `NodeIcon` with `size="inherit"` instead of `size="large"`, so the glyph takes its size from the icon tile. `--wb-public-node-icon-padding` defaults to 9px (`0.5625rem`) and now includes the 1px tile border; add 1px to a custom value to keep the old size. `--wb-public-node-icon-container-border-color` now colors the tile border only while the icon is disabled; otherwise the 1px border is transparent.
- **Breaking.** A node definition's `outputSchema` is a JSON Schema per source handle, and the 3.0.0 shape (flat `properties`, `variants` keyed by name) is no longer read: such a node offers no variables, and the editor logs a `console.warn` naming its type. Every matching variant now applies, where 3.0.0 used only the first match. The [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema) shows the rewrite.
- **Breaking.** `headerLabel` on `WorkflowBuilderPropertiesPanelProps` (`PropertiesBarProps` in 3.0.0) is shown only while nothing is selected; with a selection the header shows the selected node or edge, and `headerLabel` still names the panel region for screen readers. Render own header text that must stay visible with `PropertiesPanelHeaderContent`.
- **Breaking.** In read-only mode `setLayoutDirection`, `toggleLayoutDirection` and `openImport` from `useWorkflowBuilderActions()` do nothing, Import in the workflow menu is disabled, and the template selector, including the welcome one on an empty diagram, does not open. An Import window or template selector already open when read-only mode switches on stays open, and confirming it closes it without changing the diagram. Leave read-only mode before changing the layout direction, importing or opening the templates.
- **Breaking.** `showSnackbar` takes `tone` instead of `variant`, with the `@workflowbuilder/ui` Snackbar's values: replace `variant: 'error'` with `tone: 'critical'`, and `variant` with `tone` for the other values.
- **Breaking.** Edges are 1 px in every state, and the hit area width comes from `--wb-public-edge-hit-width` (default `12`, `20` keeps the previous one); `--wb-public-edge-stroke-width-select` and `--wb-sdk-edge-clickable-border-width` are gone, keyboard focus shows the select colour except during and after a run, when the status colour wins, and `useLabelEdgeHover` takes only `id` and returns only `hovered` and the label handlers, no `style` (pass `state` and `hovered` to `OptionalEdgePath`).
- **Breaking.** The `MessageOnError` entry of `globalControls` listens on `#/properties/customError` instead of `#/properties/missingPreviousVariable` and carries no default `text`, so the message shown in the properties panel is the one in the custom error itself. A custom error in `properties.customErrors` with `instancePath: '/missingPreviousVariable'` still marks the node, but its message no longer shows in the properties panel: set `instancePath: '/customError'` on it instead.
- **Breaking.** Icons are no longer lazy-loaded from the whole Phosphor set: a name renders only when it is built in, registered by the app through `<WorkflowBuilder.Root icons={defineIcons({ ... })}>` or by a plugin through `registerIcons`, and any other name renders a question mark and logs a warning. Install `@iconify-icons/ph` and register the icons your node types, templates and select options name under the same names (`Lightning: lightningIcon` from `@iconify-icons/ph/lightning`), or pass the data in your own components (`<Icon icon={lightningIcon} />`). Augment `Register` with the set to type icon names; without it `WBIcon` is `string`. The icon names `StatusArchived`, `StatusTemplate`, `TreeStructureDown` and `WorkflowBuilderLogo` are gone, so register your own glyph under the name you use. Icons take their color from CSS `color` instead of `fill`, and the SDK no longer depends on `@phosphor-icons/react`. `Icon` takes `size` on the `@workflowbuilder/ui` scale, `'s' | 'm' | 'l' | 'xl'` (default `'m'`), or `'inherit'` to follow the surrounding font size: replace `'small'`, `'medium'`, `'large'` and `'extra-large'` with `'s'`, `'m'`, `'l'` and `'xl'`.
- **Breaking.** After a failed `api` load (a non-2xx status, a network error or a body that is not JSON), the editor no longer opens the template selector and refuses to save for the rest of that `<WorkflowBuilder.Root>` mount, so it can no longer overwrite the workflow on the server that it could not load; a manual save shows the save error. Read `loadFailed` in `onLoad` to tell the user and offer a reload: a new Root mount loads again.
- **Breaking.** Public names follow one vocabulary: the bar above the canvas is the editor header, and what the user names is the workflow. Renamed, without aliases: `WorkflowBuilder.TopBar` -> `WorkflowBuilder.EditorHeader`, `WorkflowBuilderTopBar` -> `WorkflowBuilderEditorHeader`, the store's `documentName` and `setDocumentName` -> `workflowName` and `setWorkflowName`, the `toggleDarkMode` action -> `toggleTheme`, the `'PropertiesBar'` slot -> `'PropertiesPanel'`, `PropertiesBarProps` -> `WorkflowBuilderPropertiesPanelProps`, the `'DiagramContainer'` slot -> `'Canvas'`, `DiagramContainerProps` -> `WorkflowBuilderCanvasProps` and `WorkflowNodeTemplateProps` -> `WorkflowBuilderNodeTemplateProps`. The `PropertiesBar` component is no longer exported: mount `<WorkflowBuilder.PropertiesPanel />` and decorate the `'PropertiesPanel'` slot instead. A decorator on `'PropertiesBar'` or `'DiagramContainer'` registers nothing and logs a `console.warn` naming the new slot and linking its section of the upgrade guide.
- **Breaking.** The "Saved data has been restored" snackbar shows only when the SDK restored a saved diagram itself: one read from localStorage or returned by the `api` strategy's `load` endpoint. A starting diagram from `initialNodes` / `initialEdges` loads without it, and the `props` strategy never shows it; an app that wants the message with `props` shows its own.
- **Breaking.** Store fields read through `useStore` are renamed: `isSidebarExpanded` -> `isPaletteOpen`, `toggleSidebar` -> `setPaletteOpen`, `isReadOnlyMode` -> `isReadOnly`, `setToggleReadOnlyMode` -> `setReadOnly`. `setReadOnly` and `setPaletteOpen` take the new value; to toggle, call `toggleReadOnly()` or `togglePalette()` from `useWorkflowBuilderActions()`. `useWorkflowBuilderState()` and `useWorkflowBuilderActions()` are the supported way to read and change this state.
- **Breaking.** Styles no longer leak between the editor and the host page: the SDK writes nothing to `<html>` or `<body>` apart from a popup container, one hidden `<textarea>` that auto-growing text areas measure with and, while a modal is open, Base UI's scroll lock, every editor rule is scoped to `.workflow-builder-root` with enough weight to beat host resets, and inherited text properties, `color-scheme`, scrollbar colours and `svg { fill }` rules from the host stop at the editor's edge. The JSON editor in the import and export dialogs takes its colours from the new code tokens.

  Migration: give the editor a sized parent (it is now a positioned box that clips its contents); move `--wb-*` overrides from `:root` to `.workflow-builder-root`, except primitive tokens such as `--wb-ds-space-*`, which stay on `:root`; select the theme with `[data-wb-theme]` or the new `theme` / `onThemeChange` props instead of `html[data-theme]`; re-target host CSS that restyled editor elements with plain class rules, which are now ignored; rename `ui.base` / `ui.component` in your own `@layer` statements, the editor's defaults layer is now `wb-ui.base`; portal overlays of your own into the editor's container with `usePortalContainer()` instead of `document.body`; set `<html lang>` yourself, the SDK no longer does. See the [Upgrade to 4.0 guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/).

- **Breaking.** A validation error on a field whose name has a space, a non-ASCII letter or `%` now marks that field in the form: the validator reports its path as a plain JSON Pointer, as Ajv does, instead of percent-encoded. If you decoded `instancePath` yourself, remove that step.
- **Breaking.** `date`, `datetime` and the new `time` values picked in the editor are stored as zone-less wall time, `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm` and `HH:mm`, and mean that day and clock for every viewer. Values from outside carry a zone and are instants; the worker reads a set value in the workflow zone, UTC for now, when it compares the two. A bare time that arrives with a zone is compared as the clock written in it, without conversion. 3.0.0 stored UTC instants written by `toISOString()`.

  Node schemas declare these properties as `type: 'date'`, `type: 'datetime'` or `type: 'time'`, also inside nested objects; the SDK validates them itself, and a value passes as a date string, an `HH:mm` clock or a single variable reference. Replace `type: 'string', format: 'date'` / `format: 'time'` on picker-bound properties.

  Migration:
  - Values saved by 3.0.0 (the `y` of a `DynamicConditions` / `DecisionBranches` condition row and the `defaultValue` of a `date` / `datetime` global variable) are not converted: the editor reads the clock written in the string and drops the offset, so each shows off by its author's UTC offset. On load it logs one `console.warn` naming the locations, ending with `(migration: zone-less-date-time)`. Re-pick the values in the editor or convert the stored JSON once in the zone they were picked in; see the [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#date-and-time-values).
  - Code that read these values with `new Date(value)` no longer gets the picked moment: a `datetime` parses as local time, a `date` as midnight UTC and a `time` as an Invalid Date. Read the stored shape instead of treating it as an instant.

- The Properties panel header shows the selected node's icon in its accent, its label and its type label, or the selected edge's icon, label and "Link", with the collapse toggle on the right.
- Redesigned the editor header: it adapts to its own width (on narrow headers a ⋮ menu collects Clean up and Light / Dark). Clean up, Save as PDF, a version chip and Publish appear while the app or a plugin renders `EditorHeaderCleanUp`, `EditorHeaderSaveAsPdf`, `EditorHeaderVersion` and `EditorHeaderPublish`; the `cleanUp`, `saveAsPdf`, `version` and `publish` keys of `builtInControls` hide them.
- Buttons in sizes `s` and `xs` show 14px icons (18px and 16px before), as in `@workflowbuilder/ui`: the add button of the conditions form and of the variables panes among them. To keep the previous icons, set `--wb-public-icon-size-s: var(--wb-ds-size-225)` and `--wb-public-icon-size-xs: var(--wb-ds-size-200)` on `.workflow-builder-root`.
- The default layout's outer spacing (canvas edge, header and panel gaps) follows `--wb-public-layout-spacing`, default `0.75rem`; it was `1rem`. Set `--wb-public-layout-spacing: 1rem` to keep the previous spacing.
- The form validator reads blank text as a missing value, in nested objects too: a required `string` emptied to blank or whitespace now reports `required`, while a top-level property whose `type` lists `null` accepts it as `null`. Errors caused by a single variable reference such as `{{global.email}}` standing in for a typed value (`type`, `format`, `pattern`, also inside nested objects and arrays of strings) are no longer reported.
- Input, Select and DatePicker fields use the Body text styles and an exact height (42, 36, 32 and 28px), so an Input or a Select is 2–4px lower. `--wb-public-input-height-*` sets the height instead of a minimum, and the vertical part of `--wb-public-input-padding-*` no longer adds to it.
- Form labels use the Body S text style (12px, was 10px unless `size` was `'large'`) and no longer crop the bottom of letters such as g, p and y. A field with a label is up to 6px taller.
- Menu and Select popups get a 1px subtle border, and the Date Picker dropdown border switches to the subtle stroke. The variable suggestions list takes its border color, radius and shadow from the `--wb-public-list-box-*` variables, so it matches Menu and Select (8px radius instead of `--wb-public-input-border-radius-m`).
- The README says the demo node definitions are not executed by anything in the repository, so a run needs an executor you write.
- Snackbars fade in and rise 8px into place instead of sliding up from the viewport bottom, and fade out where they stand instead of sliding down, both over 180ms, so a stack raised above a docked panel no longer crosses it.
- `trackFutureChange` is now typed as `(changeName: string, params?: object) => void` instead of a rest parameter, so editors and the API reference show both parameters by name. Calls are unchanged.
- The bundled UI picks up new design tokens: new spacing in node headers, bodies and rows, and stronger Dark status text and icon colors.
- The bundled UI picks up new design tokens: new colors for the outline Chip, the Snackbar borders and the Dark edge strokes.
- The bundled UI makes Input, Text area, Select and Date Picker trigger borders stronger on hover instead of fading them.

### Removed

- **Breaking.** `EdgeLabel` no longer accepts `icon`. The component never rendered it, so remove the prop; to show an icon, pass it in `content`.
- **Breaking.** `--wb-ds-canvas-edge-stroke-bold` and `--wb-ds-canvas-edge-stroke-critical` are removed, and `--wb-ds-canvas-edge-stroke-regular` is 1px instead of 2px, so an edge label's border is 1px, also when selected (2px and 3px before). Use `var(--wb-ds-size-37)` (3px) for the bold stroke, `var(--wb-ds-size-25)` (2px) for the previous regular one, and `var(--wb-ds-colors-red-500)` in Light or `var(--wb-ds-colors-red-400)` in Dark for the critical stroke; set `--wb-public-edge-label-border-size` and `--wb-public-edge-label-border-size-selected` to keep the previous label borders.
- **Breaking.** `getHandleId` no longer takes `nodeId`. The option was already ignored in 3.0: remove it where you pass it.
- **Breaking.** Uischema options that no renderer read are removed from the types: `inputType` on a `Text` element, `variant` on a `MessageOnError` element, and `required`, `size` and `variant` on a `RichText` element. They never changed the form, so delete them from your uischemas.
- **Breaking.** `size` is removed from the `Label` uischema element and from the `FormControlWithLabel` component: a form label has one text size. Delete the option. To emphasise a `Label` element, set `variant: 'title'`.
- **Breaking.** `WorkflowBuilderNodeTemplateProps` (`WorkflowNodeTemplateProps` in 3.0.0) and the built-in node templates no longer take `isConnecting`, which they never read: remove it where you pass it.
- **Breaking.** The 3.x way of extending the editor header, the palette and the properties panel is removed; `builtInControls`, the `…Content` and `…MenuItem` components, `useWorkflowBuilderState()` and `useWorkflowBuilderActions()` are the only way. Using a removed element logs a `console.warn` naming its replacement and linking its section of the upgrade guide, in production too. Removed, with the replacement:
  - the `OptionalAppBarTools` slot -> `EditorHeaderToolsContent`, plus `builtInControls={{ save: false }}` to hide Save and `autoSave: false` in `integration` to stop the automatic saves;
  - the `OptionalAppBarControls` slot -> `EditorHeaderControlsContent`;
  - the `OptionalFooterContent` slot -> `PaletteFooterContent`;
  - the `getControlsDotsItems` function decorator -> `WorkflowMenuItem`, plus `builtInControls` to hide `export` and `import`;
  - `onDuplicateClick` on `ProjectSelectionProps` -> `WorkflowMenuItem`;
  - `onMenuHeaderClick` on `WorkflowBuilderPropertiesPanelProps` (`PropertiesBarProps` in 3.0.0) -> `PropertiesPanelMenuItem`;
  - `PropertiesPanelFooter` -> `PropertiesPanelFooterContent`, which also renders from outside the panel's content;
  - `ProjectSelection`, `ProjectSelectionProps` and the `'ProjectSelection'` slot -> no direct replacement: menu items go through `WorkflowMenuItem`, `builtInControls` hides `settings` and `workflowRename`, the built-in title hides with `builtInControls={{ workflowName: false, folderName: false }}`, and an own title is built from `useWorkflowBuilderState().workflowName` with `setWorkflowName` and `openSettings` from `useWorkflowBuilderActions()`.

### Fixed

- Selecting another node no longer resets or replaces a Select value in its properties, and text typed for one node is no longer written to another. A condition keeps its "is equal" operator when the left operand changes type. The properties form now mounts anew for each selected node, so collapsed sections reset and custom `jsonForm` renderers lose their local state and run their mount and unmount effects on every selection change.
- The node subtitle no longer crops the bottom of letters such as g, p and y.
- The Delete button in the properties panel is disabled in read-only mode, where it used to look active and do nothing.
- The title field of a branch in the Decision properties now fills its card instead of stopping at the input's own width.
- The bundled UI shows a focus ring on the Date Picker trigger when it is reached with the keyboard.
- Edges can be hovered and selected along their whole length on a page whose CSS dashes SVG paths (`svg path { stroke-dasharray: … }`), and such a rule no longer dashes the edge line. To dash an edge yourself, pass `style` to `EnhancedBaseEdge` or set `lineType` on `EdgePath`.
- Node data written by `setNodeData` / `setNodeProperties` is no longer frozen by immer, so code that writes into it (for example a JSON Schema validator) no longer throws `object is not extensible`.
- A field, palette or node label that matches the name of a group of the editor's translations, such as `validation`, now shows as written instead of an i18next "returned an object" notice.
- `MessageOnError` now shows its `text` whenever it is set, as plain text or as a translation key, instead of the raw validation error.
- The bundled UI uses an icon-only button's tooltip as its `aria-label` when none is set. The editor's built-in buttons keep the same accessible names.
- The decision node's Add branch and the AI agent node's Add tool on the canvas are disabled while the editor is read-only, and change nothing then; so is Add branch in the decision node's properties panel.
- Dragging a node from the palette onto the canvas now works on touch devices. Generated ids fall back to `crypto.getRandomValues()` when `crypto.randomUUID()` is unavailable (e.g. plain HTTP on a LAN address), and the palette listens for pointer down instead of mouse down.
- The Text control treats an `integer` field like a `number` one: it shows a number input and hands over a number instead of a string, so the field no longer fails its own schema.
- The tool options in the AI agent's Add Tools dialog show 16px icons, like the other selects, instead of 8px ones.
- With React Flow 12.12, two `useSetSelection` calls in the same tick left both selections in place. The last call now replaces the first, as it does on earlier React Flow versions.
- A `Switch` control without a label in a `HorizontalLayout` row sits at the right edge of the row again.
- Typing `{{` before an existing variable in a variable text field no longer corrupts the text. Before, a brace vanished, a character was duplicated, the caret jumped to the end of the field and the variable picker did not open, so a variable could not be inserted there.
- The multi-line variable text field now scrolls with the mouse wheel.

## [3.0.0] - 2026-10-02

Design System 2.0. Components, design tokens, typography and the public CSS custom properties follow the new design library, and the bundled UI library is now the in-repo `@workflowbuilder/ui`, rebuilt on Base UI. Entries marked **Breaking** need action when upgrading from 2.3.0. The [3.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-3/) walks through each of them.

### Added

- `useSetSelection` hook: returns a function that replaces the selection with the given nodes and edges, as a click does for one element.
- `showSnackbar` and `closeSnackbar`: put an app's own snackbars in the editor's snackbar stack, next to the SDK's. Each call shows its own snackbar unless it passes a `key`, `autoHideDuration: null` keeps it until it is closed, and both do nothing before an editor mounts.
- `PropertiesPanelFooter`: renders its children in the properties panel's footer from anywhere inside the panel's content, such as a JsonForms control. The footer disappears when it has nothing to show.
- `isStartNode?: boolean` on node data, marking the workflow's entry point. Declare it on the palette item (`NodeDefinition`) and the editor copies it into the node's `data` when the node is dropped, so execution integrations can read `data.isStartNode` instead of matching the node's xyflow `type` against `'start-node'`. `templateType` keeps selecting the visual template only.
- `JsonForms`, exported beside the other JsonForms primitives, so a custom control can render a separate schema and data with the editor's own renderers and validator.
- `Menu.TriggerButton`: an icon-only trigger that shows the pressed state while its `Menu` is open.
- `useSelfLoopApexY`, for custom edges that draw their own self-connecting loop.
- `wb-text-{family}-{size}[-emphasized]` utility classes for the Design System 2.0 type roles (40 styles: Display, Headline, Title, Body, Label, Node, UI/Code) in `@workflowbuilder/ui`. Poppins and Inter (for the `wb-text-code` role) now ship with `@workflowbuilder/ui` itself, so the classes work standalone; the SDK inherits the fonts through the UI package instead of bundling its own. The fortieth style is `wb-text-code-mono`, an additional monospace role not named in the design system.
- `closeLabel` on `Modal` and `expandLabel` / `collapseLabel` on `Collapsible`, all with English defaults. The SDK supplies its localized labels to these controls.
- `disabled?: boolean` on `WorkflowNodeTemplateProps`. The built-in templates forward it; see the palette entry under Changed for custom templates.

### Changed

- **Breaking.** Replace the design-token surface published as `--ax-*` custom properties with `--wb-ds-*` properties generated from the Design System 2.0 Figma variables, with renamed and re-scaled primitives, semantic colours per theme, and new canvas, shadow (effects) and component role sets. The upgrade guide maps token families and lists primitive changes; most old tokens have no direct counterpart.
  - Move every override of an `--ax-*` design token to the `--wb-ds-*` property listed for it in the upgrade guide. There are no compatibility aliases, and a token with no listed counterpart has none.
  - Expect a repainted palette wherever tokens are used unchanged: the brand accent is `#3969ff`, and the red, green and orange scales carry new values. Warning surfaces shift the most, because the orange scale was rebuilt around `--wb-ds-colors-orange-500` (`#fdac1b`).

  New in the export and used by the components: canvas node body and row metrics (`--wb-ds-canvas-node-body-*`, `--wb-ds-canvas-node-row-*`), node focus ring colours and shadow (`--wb-ds-canvas-node-focus-ring-*`, `--wb-ds-shadow-canvas-focus-ring-node-*`), selected list backgrounds (`--wb-ds-ui-bg-selected`, `--wb-ds-ui-bg-selected-hover`), ghost button label roles that hold WCAG AA on every tint (`--wb-ds-components-button-ghost-*-text-default`), and the size steps that button heights and icon sizes now resolve from.

- **Breaking.** Move the public component override surface from the `--ax-public-*` prefix to `--wb-public-*`, with no compatibility aliases.
  - Replace the `--ax-public-` prefix with `--wb-public-` in every consumer override.
  - Check each overridden name against the 3.0 upgrade guide's CSS custom property renames and removed-property list rather than renaming the prefix mechanically.
- **Breaking.** Split the SDK custom properties into a public override surface and a private one. The public controls take the `--wb-public-` prefix; everything else moves to `--wb-sdk-` and is no longer part of the supported surface.
  - Rename `--wb-background-color` to `--wb-public-background-color`, `--wb-font-family` to `--wb-public-font-family`, `--wb-transition` to `--wb-public-transition`, and the supported `--wb-scroll-*` properties to `--wb-public-scroll-*`; the previously documented `--wb-scroll-thumb-hover-color` was never consumed and has no counterpart.
  - Drop overrides of any other `--wb-<name>` property. They now live under `--wb-sdk-<name>`, which is private and may change without a major release.
- **Breaking.** Rebuild `Button` on the Design System 2.0 specification. It takes `variant`, `size` and `shape`, and composes its content from `prefixIcon`, `children` and `suffixIcon` instead of inferring a subtype from the children structure. The variant list is `primary`, `secondary`, `critical`, `success` and a ghost treatment of each; sizes are letter-based; `shape` is `default`, `square` or `round`. A warning `Snackbar` renders its action button as `secondary`.
  - Migrate variants: `gray` and the old outlined `secondary` both become the solid grey `secondary` (use `ghost-secondary` where the outlined treatment should stay), `error` becomes `critical`, `ghost-destructive` becomes `ghost-critical`, and `warning` becomes `critical` for destructive actions or `secondary` for cautionary ones.
  - Migrate sizes: `extra-large`, `large`, `medium`, `small`, `extra-small` become `xl`, `l`, `m`, `s`, `xs`. The `xx-small` and `xxx-small` steps are gone.
  - Replace `shape="circle"` with `shape="round"` on `Button`, which also gains `shape="square"`. `SegmentPicker` keeps `shape="circle"`; its default shape is now spelled `'default'` instead of the empty string, and the shape union is exported as `SegmentPickerShape`.
  - Rename `Variant` to `ButtonVariant`. `BaseRegularButtonProps` and the old label/icon/icon-and-label component subtypes are removed; `LabelButtonProps` and `IconButtonProps` are redefined for the new API.
  - Retarget public button overrides: the `gray`, `error`, `warning` and `ghost-destructive` variable families no longer exist, and the size suffixes in variable names follow the new scale. The `secondary` family now describes the solid grey variant, so overrides written for the old outlined `secondary` belong on `ghost-secondary`.
- **Breaking.** Rebuild `NavButton` on the Design System 2.0 specification: it takes `size`, `variant` (`square`, `round`, `plain`), `prefixIcon`, `suffixIcon` and `children` instead of inferring a subtype from the children structure, and the selected state no longer shares a treatment with the pointer-down state.
  - Pass icons through `prefixIcon` or `suffixIcon`. An icon passed as `children` is rendered as label content, not as an icon.
  - Migrate sizes to the letter scale.
  - Move an icon passed as `SegmentPicker.Item` children to an explicit icon slot. `SegmentPicker` keeps its API but adopts the new slots.
- **Breaking.** Rebuild the form controls on one field composition. `Input`, `TextArea`, `Select` and `DatePicker` render inside a shared `Field` that provides an associated label, helper text, a required marker and the visual state, so a label no longer has to be wired up by hand. `Input` and `TextArea` take letter sizes, icon slots and an optional clear action; `Select` and `DatePicker` gain `label`, `helperText`, `state`, `isRequired` and `id`, and paint a disabled background.
  - Replace the boolean `error` prop on `Input` and `TextArea` with `state="critical"`. `state` also carries `success` and `read-only`.
  - Replace `startAdornment` and `endAdornment` with `prefixIcon` and `suffixIcon`.
  - Migrate `Input` and `TextArea` sizes from `large`, `medium`, `small` to `l`, `m`, `s`; `xs` is new. `Select`'s `size` and `DatePicker`'s `inputSize` keep the word-based scale and map it internally.
  - Retarget the public control variables: the `Input` `-error` families and `TextArea` background and border `-error` properties become `-critical` (`Select` keeps `-error`), and the size suffixes in `--wb-public-input-padding-*`, `--wb-public-input-gap-*` and `--wb-public-input-border-radius-*` follow the letter scale (`-medium` becomes `-m`, and so on); `TextArea`'s error text-colour override is removed.

  New public properties cover the states the old surface had no lever for: success and hover borders, disabled backgrounds, icon and placeholder colours, and the label, helper and required-marker colours of the field composition.

- **Breaking.** Stop resetting the font of the whole document. Typography is bound to the built-in type roles and to the public `--wb-public-font-family` lever, so setting that one variable rethemes both the roles and the builder root. Small text on SDK surfaces takes an explicit 10px, 11px or 12px role per surface, including the 12px code editor text that now matches the code role.
  - Set the font on host pages that relied on the SDK stylesheet for it; the SDK only styles its own subtree now.
  - Set `--wb-public-font-family` instead of overriding font declarations on SDK elements. The previous per-element overrides no longer reach every surface.
- **Breaking.** Ship the fonts as `.woff2` assets next to the stylesheets, with only the two dominant faces inlined.
  - Preserve the published `dist/assets` directory next to copied stylesheets so their relative font URLs keep resolving.
  - If a Content Security Policy exists, allow `data:` and `'self'` or the serving origin in `font-src`, or in `default-src` when `font-src` is absent.

  Both packages ship the SIL Open Font License texts (`OFL-poppins.txt`, `OFL-inter.txt`) in `dist/assets` next to the font files, so copying that directory keeps the redistribution licensed. Only Poppins latin 400 and 600 are inline. Other weights, Inter, and non-ASCII glyphs use `font-display: swap` assets and may briefly render in the fallback font; preload the relevant files when that flash of unstyled text (FOUT) is unacceptable.

- **Breaking.** Place the apex of a self-connecting edge 48px above the source node's top edge, for any node height. `SELF_CONNECTING_EDGE_LABEL_OFFSET` is now `48` and is measured from that edge, and `SelfConnectingEdge` no longer takes `nodeHeight` (the node height alone cannot place the apex, since ports sit at a fixed offset inside the header rather than at mid-height). Previously the loop was drawn a flat 100px above the source port, which on a 64px node put the apex 68px above its top edge.
  - Drop the `nodeHeight` prop from any custom use of `SelfConnectingEdge`; the component reads the node position from the React Flow store.
- **Breaking.** Show the properties panel's Delete button only when `onDeleteClick` is passed, so a decorator on the `'PropertiesBar'` slot can remove it.
  - Call `onDeleteClick?.()` in a decorator that calls `onDeleteClick`.
- **Breaking.** Render palette entries in the canvas Node states instead of their own styling: hover is the Node Hover state, the drag preview is the default state, and entries that cannot be added (read-only mode) render the Node Disabled state instead of a faded copy.
  - Forward `disabled` to `NodePanel.Root`, `NodeIcon` and `NodeDescription` in custom node templates, otherwise the palette entry looks draggable while the palette is locked (the wrapper no longer fades it).
- **Breaking.** Declare a single top-level cascade layer in the SDK stylesheet: XYFlow's stylesheet and the SDK resets moved from the `ext-lib` / `reset` layers into `ui.base`, and the file opens with the same `@layer ui.base, ui.component;` statement as every `@workflowbuilder/ui` stylesheet. Component styling no longer depends on stylesheet load order.
  - If you targeted the removed `reset` / `ext-lib` layer names, use plain unlayered CSS, which wins over all library layers.
- Bundle the in-repo `@workflowbuilder/ui`, rebuilt on [Base UI](https://base-ui.com/), instead of `@synergycodes/overflow-ui@1.0.0-beta.27` (built on MUI / Mantine / Emotion / Floating UI). `@base-ui/react` is now a regular dependency of the SDK (installed automatically, not bundled) rather than an inlined implementation detail. Bundled component visuals and interaction details change accordingly. The SDK's exported symbols are unchanged, but public types deriving from the UI library (`InputControlProps`, `TextAreaControlProps`) now build on `@workflowbuilder/ui` type shapes (picked keys unchanged). The internal DOM structure and class names of all bundled UI changed (MUI Base and Mantine to Base UI), so styles or tests written against those internal class names may need updating. Modal open and close now run their enter and exit fade transitions (previously the dialog appeared and disappeared instantly).
- Show two different SDK snackbars of the same variant together instead of dropping the second.
- Leave the runtime `measured` node sizes and the `dragging` flag out of saved and exported diagrams (`getStoreDataForIntegration`, the localStorage/API/props integrations). Nodes are measured again on load, so stored data cannot carry stale dimensions.
- Make canvas node shells a fixed 241px wide, down from 16.125rem (258px at the default root font size), so their width no longer scales with the root font size.
- Align node sections and the rows inside them (Decision branches, AI tool rows) with the design library: 8px padding and gap everywhere, 4px row radius and 8px section radius, where before the rows used 12/10px padding and a 6px radius. Padding, gap and radius bind to the `canvas/node/body-*` and `canvas/node/row-*` roles instead of raw spacing primitives. A row carries the content background (`canvas/node/bg-content-default`) and its label renders at Body/S Emphasized; the border a row used to draw is gone, and only the section and the AI tools wrapper outline, with `canvas/node/stroke-default`.
- Let decision branch rows and AI tool rows fill the width their section offers, as the design library's `Node / Row` does, instead of capping it with a width derived from the node shell. At the default node width a row measures 205px. Long labels truncate at the section edge instead of overflowing it, and branch rows are spaced with the node body gap (8px) like tool rows. The derived cap survives only in the vertical (DOWN) layout, where a branch row has no design master and an uncapped label would widen the node.
- Show the full label of decision branch rows and AI tool rows as a native tooltip (`title`), so a clipped row stays readable.
- Render the dynamic-conditions counter tag with the UI `Chip` component. It keeps the same neutral surface colours and takes the DS 2.0 chip metrics: a 10px label (was 12px) in a 20px-tall pill with slightly tighter padding.
- Take the colour of the canvas grid dots from the design tokens instead of the React Flow default.
- Use the `secondary` button variant for the import dialog's "Ignore and import" action instead of the removed `warning` variant.

### Removed

- **Breaking.** Remove the legacy typography utility classes in favour of the Design System 2.0 type roles.
  - `ax-public-h1` through `ax-public-h12` and `ax-public-p1` through `ax-public-p12` have no one-to-one replacement. Migrate each to the `wb-text-{family}-{size}[-emphasized]` role that matches its semantic use.
  - Migrate `ax-public-button-large`, `ax-public-button-medium`, `ax-public-button-small` and `ax-public-button-extra-small` to `wb-text-label-xl-emphasized`, `wb-text-label-l-emphasized`, `wb-text-label-m-emphasized` and `wb-text-label-s-emphasized`.
  - Migrate `ax-public-edge-label-medium`, `ax-public-edge-label-small` and `ax-public-edge-label-extra-small` to `wb-text-label-m`, `wb-text-label-m` and `wb-text-label-s`.

### Fixed

- Stop `ModalProvider` from touching `document` during server-side rendering; the modal portal mounts after hydration. Fixes `ReferenceError: document is not defined` when the editor renders in SSR frameworks such as Next.js.
- Fix CSS variable names that pointed at non-existent tokens: the variables-settings modal picks up its token-defined colors, spacing, and radii, and diagram edge labels use their intended hover/selection colors.
- Mark the current language as selected in the language menu (`menuitemradio` with `aria-checked`).
- Keep the app bar's folder label on one line while the diagram title is being edited. The title already carried `white-space: nowrap`; the label next to it did not, so the wider edit field pushed it over two lines.
- Restore the 8px gap between controls stacked in a nested `VerticalLayout` in the properties form, such as the two selects under the AI Agent node's Operational Settings. The nested layout referenced a class its stylesheet never declared, so its children rendered as plain blocks with no gap. The root layout was never affected: `.json-form-container > div` gives it a 16px gap on its own.

## [2.3.0] - 2026-08-12

### Added

- `logo` and `logoHref` props on `<WorkflowBuilder.Root>`. `logo` accepts an image URL, `{ light, dark }` per-theme URLs, or a custom element and replaces the built-in app-bar logo; `logoHref` wraps it in a link.
- `maxRows` option on the `TextArea` uischema control, capping how far the field auto-grows.

### Changed

- Slim the base install to `@workflowbuilder/sdk @xyflow/react zustand`. `@jsonforms/core`, `@jsonforms/react`, `i18next`, `react-i18next`, `i18next-browser-languagedetector` and `immer` moved from peer to regular dependencies and install automatically. JsonForms authoring primitives (`withJsonFormsControlProps`, `rankWith`, `useJsonForms`, `RuleEffect`, `ControlProps`, …) are now re-exported from `@workflowbuilder/sdk`, so custom renderers need no extra installs.
- Drop the decision node's node-level output port; branches are its only outputs. Edges drawn from the old bare `source` handle lose their connection point.

### Fixed

- Add vertical spacing between branch cards in the decision properties panel. The accordion layout no longer lays out classless child divs, so custom controls should style their own root.
- Stop the language selector from showing "EN" while the UI renders Polish for regional locales (e.g. `pl-PL`).

## [2.2.0] - 2026-06-29

### Added

- Keyboard zoom in the editor: `Ctrl/Cmd` with `+`/`=` zooms in and `Ctrl/Cmd` with `-` zooms out while the canvas is focused.

### Changed

- Render the app bar's "Duplicate to Drafts" menu item only when an `onDuplicateClick` handler is provided, removing the default no-op button.

### Fixed

- Stop the delete confirmation modal from opening when Delete or Backspace is pressed with nothing selected.
- Surface validation errors when nodes load before the palette. A race between node and palette loading previously dropped newly applicable errors (for example, for fields not evaluated earlier), so the node showed only a "!" indicator until selected.
- Block edge creation in read-only mode.
- Block cut and paste in the diagram in read-only mode; copying is still allowed.
- Use the SDK's own `templateSelector.title` string for the template selector modal title instead of an unrelated plugin translation key.

## [2.1.0] - 2026-06-16

### Added

- `isValidConnection` and `reactFlowProps` props on `<WorkflowBuilder.Root>`. `isValidConnection` validates connections as the user draws them; `reactFlowProps` forwards extra props to the ReactFlow canvas.
- `useWorkflowBuilderActions()` hook for custom layouts that omit `<WorkflowBuilder.TopBar />`, exposing the imperative save / import / export / settings / read-only / theme / layout-direction actions. Also exports the `WorkflowBuilderActions`, `LayoutChangeOptions`, and `Theme` types. See [Custom toolbar without the app bar](https://www.workflowbuilder.io/docs/guides/configuring-the-editor/#custom-toolbar-without-the-app-bar).
- `edgeTemplates` prop on `<WorkflowBuilder.Root>` for custom edge renderers. Pass a `{ [edgeType]: Component }` map of components taking ReactFlow's `EdgeProps`; edges whose `type` matches a key render with your component, and unregistered types fall back to the built-in `labelEdge`. Also exports the `WorkflowBuilderEdgeTemplates` type.

### Fixed

- Re-measure node internals when `layoutDirection` changes, so edges re-route to the new handle positions instead of the stale ones React Flow had cached.
- Theme now lives in a shared store applied to the DOM on `<WorkflowBuilder.Root>` mount, so a persisted theme paints on first load even without the app bar and multiple consumers stay in sync. Reads of `document` / `localStorage` are guarded, so importing the SDK server-side no longer throws.

## [2.0.1] - 2026-05-29

### Fixed

- Stop `NodeProperties` from pushing a phantom undo entry when JsonForms re-emits `onChange` after an external `data` change (e.g. just after `undo()`), which previously cleared `future` and broke redo.
- Remove nested `var(var(...))` from palette `variables.css` that broke strict CSS parsers (e.g. Lightning CSS / Next.js Turbopack).
- Drop `nodeId` from handle IDs. Compound nodes (decision, AI agent, conditional) can now declare default ports statically (e.g. in JSON-defined `defaultProperties`) and copy/paste no longer requires custom handle rewriting after a node ID change. `getHandleId({ nodeId })` still compiles. The argument is optional, marked `@deprecated`, and ignored at runtime. Diagrams saved with the 2.0.0 `<nodeId>:<handleType>[:inner:<innerId>]` format are auto-migrated to the new `<handleType>[:inner:<innerId>]` form on `setDiagramModel` and `setStoreDataFromIntegration`.
- Stabilize horizontal port Y on built-in node templates so multi-line descriptions no longer shift the port and bend edges between adjacent nodes. Pins the resulting port to the NodeIcon's vertical center via a global CSS rule scoped to a SDK-owned anchor class. Also fixes a latent bug where `DecisionNodeTemplate` hardcoded `Position.Right` on the source handle instead of honoring `layoutDirection`.

## [2.0.0] - 2026-05-22

First public npm release. The major bump continues the Workflow Builder version line (1.0 / 1.1 / 1.2 shipped as a monorepo bundled with the app); the redistribution as a standalone React SDK package is the breaking change that justifies 2.0.

### Added

- `<WorkflowBuilder.Root>` compound component with `TopBar`, `Palette`, `Canvas`, `PropertiesPanel`, and `DefaultLayout` subcomponents.
- Plugin API: `registerComponentDecorator`, `registerFunctionDecorator`, `registerPluginTranslation`.
- Integration types: `IntegrationStrategy`, `OnSaveExternal`, `IntegrationDataFormat`.
- Bundled CSS (`@workflowbuilder/sdk/style.css`) covering the editor, `@xyflow/react`, and `@synergycodes/overflow-ui` styles.
- Type definitions bundled into a single `dist/index.d.ts` — all required types (icons, domain models, plugin API) are inlined, no extra installs needed.

### Changed

- Distribution model: editor is now consumed via `npm install @workflowbuilder/sdk` instead of cloning the monorepo. Consumers no longer need monorepo tooling, tsconfig paths, or workspace symlinks.

[4.0.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/4.0.0
[3.0.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/3.0.0
[2.3.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/2.3.0
[2.2.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/2.2.0
[2.1.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/2.1.0
[2.0.1]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/2.0.1
[2.0.0]: https://www.npmjs.com/package/@workflowbuilder/sdk/v/2.0.0
