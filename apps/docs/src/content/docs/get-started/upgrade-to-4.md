---
title: Upgrade to 4.0
description: What changed between @workflowbuilder/sdk 3.0.0 and 4.0.0, and between @workflowbuilder/ui 1.0.0 and 2.0.0, and how to migrate an app, its styles and the workflows it saved.
sidebar:
  order: 7
---

Version 4.0 gives the editor header, the palette and the properties panel one extension model,
names public API and props one way, moves auto-save and the initial load to
`<WorkflowBuilder.Root>`, has the app register the icons it uses, and separates the editor's
styles from the host page's. `@workflowbuilder/ui` moves to 2.0.0 in the same release.

Every breaking entry in the
[SDK changelog](https://github.com/synergycodes/workflowbuilder/blob/main/packages/sdk/CHANGELOG.md)
and the [UI changelog](https://github.com/synergycodes/workflowbuilder/blob/main/packages/ui/CHANGELOG.md)
has a section on this page, with the same names and the same step. TypeScript reports a renamed
or removed export, type or prop. Slot and function decorator names are strings, so TypeScript does
not report a removed or renamed one; the editor logs a `console.warn` naming the replacement
instead. The other changes are silent, so read their sections even when the build
passes. Three of them reach most apps: [Icons](#icons),
[Saving and loading](#saving-and-loading) and the
[style boundary](#style-boundary-between-the-editor-and-the-host-page), which needs the editor
to have a sized parent. [What looks different](#what-looks-different) lists the changes that
need no action.

## Renamed names

Public names follow one vocabulary: the bar above the canvas is the editor header, and what the
user names is the workflow. The old names have no aliases.

| 3.0                         | 4.0                                   |
| --------------------------- | ------------------------------------- |
| `WorkflowBuilder.TopBar`    | `WorkflowBuilder.EditorHeader`        |
| `WorkflowBuilderTopBar`     | `WorkflowBuilderEditorHeader`         |
| store `documentName`        | `workflowName`                        |
| store `setDocumentName`     | `setWorkflowName`                     |
| action `toggleDarkMode`     | `toggleTheme`                         |
| slot `'PropertiesBar'`      | `'PropertiesPanel'`                   |
| `PropertiesBarProps`        | `WorkflowBuilderPropertiesPanelProps` |
| slot `'DiagramContainer'`   | `'Canvas'`                            |
| `DiagramContainerProps`     | `WorkflowBuilderCanvasProps`          |
| `WorkflowNodeTemplateProps` | `WorkflowBuilderNodeTemplateProps`    |

The `PropertiesBar` component is no longer exported: mount `<WorkflowBuilder.PropertiesPanel />`
and decorate the `'PropertiesPanel'` slot instead. A decorator registered on `'PropertiesBar'` or
`'DiagramContainer'` registers nothing and logs a `console.warn` naming the new slot.

`showSnackbar` takes `tone` instead of `variant`; see [Tone](#tone).

## Removed slots and props

The 3.x way of extending the editor header, the palette and the properties panel is removed.
`builtInControls`, the `…Content` and `…MenuItem` components, `useWorkflowBuilderState()` and
`useWorkflowBuilderActions()` replace it; see
[Configuring the editor](/guides/configuring-the-editor/) and
[Build a plugin](/guides/build-a-plugin/). A removed slot or function decorator, or a removed
prop passed through a decorator, logs a `console.warn` naming its replacement, in production too.
A removed component is no longer exported, so importing it fails the type check and the build.

| Removed                                                                | Replacement                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OptionalAppBarTools` slot                                             | `EditorHeaderToolsContent`; `builtInControls={{ save: false }}` hides Save, and `autoSave: false` in `integration` stops the automatic saves                                                                                                                                                                                                                                 |
| `OptionalAppBarControls` slot                                          | `EditorHeaderControlsContent`                                                                                                                                                                                                                                                                                                                                                |
| `OptionalFooterContent` slot                                           | `PaletteFooterContent`                                                                                                                                                                                                                                                                                                                                                       |
| `getControlsDotsItems` function decorator                              | `WorkflowMenuItem`; `builtInControls` hides `export` and `import`                                                                                                                                                                                                                                                                                                            |
| `onDuplicateClick` on `ProjectSelectionProps`                          | `WorkflowMenuItem`                                                                                                                                                                                                                                                                                                                                                           |
| `onMenuHeaderClick` on `PropertiesBarProps`                            | `PropertiesPanelMenuItem`                                                                                                                                                                                                                                                                                                                                                    |
| `PropertiesPanelFooter`                                                | `PropertiesPanelFooterContent`, which also renders from outside the panel's content                                                                                                                                                                                                                                                                                          |
| `ProjectSelection`, `ProjectSelectionProps`, `'ProjectSelection'` slot | No direct replacement: menu items go through `WorkflowMenuItem`, `builtInControls` hides `settings` and `workflowRename`, the built-in title hides with `builtInControls={{ workflowName: false, folderName: false }}`, and an own title is built from `useWorkflowBuilderState().workflowName` with `setWorkflowName` and `openSettings` from `useWorkflowBuilderActions()` |

A plugin function has no JSX of its own, so it renders these components from a component it
registers on the `OptionalAppChildren` slot; see
[A plugin that adds UI](/guides/build-a-plugin/#a-plugin-that-adds-ui).

Header content also moves. A decorator on `OptionalAppBarControls` with `place: 'before'`
rendered after the language selector; `EditorHeaderControlsContent` renders ahead of every
built-in control, or after all of them with `place="after"`.

A plugin that added a Save button of its own through `OptionalAppBarTools` usually took over
saving too. In 4.0 auto-save does not depend on the header (see
[Auto-save runs from Root](#auto-save-runs-from-root)), so such an app also needs
`autoSave: false`:

```tsx
<WorkflowBuilder.Root
  builtInControls={{ save: false }}
  integration={{ strategy: 'props', onDataSave, autoSave: false }}
>
  <WorkflowBuilder.DefaultLayout />
  <EditorHeaderToolsContent>
    <MySaveButton />
  </EditorHeaderToolsContent>
</WorkflowBuilder.Root>
```

## Store fields

Store fields read through `useStore` are renamed:

| 3.0                     | 4.0              |
| ----------------------- | ---------------- |
| `isSidebarExpanded`     | `isPaletteOpen`  |
| `toggleSidebar`         | `setPaletteOpen` |
| `isReadOnlyMode`        | `isReadOnly`     |
| `setToggleReadOnlyMode` | `setReadOnly`    |

`setReadOnly` and `setPaletteOpen` take the new value. To toggle, call `toggleReadOnly()` or
`togglePalette()` from `useWorkflowBuilderActions()`. `useWorkflowBuilderState()` and
`useWorkflowBuilderActions()` are the supported way to read and change this state.

## Icons

Icons are no longer lazy-loaded from the whole Phosphor set. A name renders only when it is built
in, registered by the app through the `icons` prop of `<WorkflowBuilder.Root>` or by a plugin
through `registerIcons`; any other name renders a question mark and logs a warning. Install
`@iconify-icons/ph` and register the icons your node types, templates and select options name,
under the same names:

```tsx
import lightningIcon from '@iconify-icons/ph/lightning';
import { WorkflowBuilder, defineIcons } from '@workflowbuilder/sdk';

const appIcons = defineIcons({ Lightning: lightningIcon });

declare module '@workflowbuilder/sdk' {
  interface Register {
    icons: typeof appIcons;
  }
}

<WorkflowBuilder.Root icons={appIcons} nodeTypes={nodeTypes} />;
```

A 3.0 icon name is a Phosphor name; its import path is the name in kebab case, so `PlayCircle`
comes from `@iconify-icons/ph/play-circle`. Augmenting `Register` with the set types icon names;
without it `WBIcon` is `string`. In your own
components you can pass the data instead of a name: `<Icon icon={lightningIcon} />`.

- The icon names `StatusArchived`, `StatusTemplate`, `TreeStructureDown` and
  `WorkflowBuilderLogo` are gone, so register your own glyph under the name you use.
- Icons take their color from CSS `color` instead of `fill`, the ones inside
  `@workflowbuilder/ui` components included: a `fill` rule on their `svg` no longer reaches the
  shapes, so tint them through `color`.
- Neither the SDK nor `@workflowbuilder/ui` depends on `@phosphor-icons/react` any more. If your
  app imports it, add it to your own dependencies.
- `Icon` takes `size` on the `@workflowbuilder/ui` scale, `'s' | 'm' | 'l' | 'xl'` (default
  `'m'`), or `'inherit'` to follow the surrounding font size: replace `'small'`, `'medium'`,
  `'large'` and `'extra-large'` with `'s'`, `'m'`, `'l'` and `'xl'`.

[Icons](/guides/configuring-the-editor/#icons) covers own SVGs and icons registered by a plugin.

## Saving and loading

### Auto-save runs from Root

Auto-save, the save after a change and the save on tab close, runs from
`<WorkflowBuilder.Root>` instead of the Save button, as does the new save on unmount below. In 3.0 it ran only while the built-in Save
button was mounted, so a custom layout without the editor header and an app that replaced the
Save button did not save automatically. In 4.0 they do. Pass `autoSave: false` in `integration`
to keep saving manual; the Save button and `save()` still write:

```tsx
<WorkflowBuilder.Root integration={{ strategy: 'api', endpoints, autoSave: false }} />
```

### Unsaved changes are saved when Root unmounts

`<WorkflowBuilder.Root>` saves unsaved changes when it unmounts, for example on a route change
in a single-page app, as it does on tab close. 3.0 had no such save, so an app that discarded
edits by unmounting the editor now gets them saved. The save is skipped while another save is
still running, so edits made after that save started are not written. Pass `autoSave: false` in
`integration` to keep saving manual.

### Automatic saves write only unsaved changes

Automatic saves, after a change, on tab close and when the Root unmounts, write only unsaved
changes, so an integration no longer receives a save when an untouched editor closes. If your backend relied on that save,
call `save()` from `useWorkflowBuilderActions()` where it needs one.

Unsaved means different from what the editor itself loaded or last saved. A write your host makes
outside `save()` and `onDataSave` does not count: if the user then edits the canvas back to what that
write held, no automatic save follows and the stored diagram keeps the host's version. Persist through
`save()`.

### The initial load

The initial load changes in three ways:

- A `name` prop no longer counts as diagram data, so an empty diagram with only a name gets the
  welcome template selector. Pass an `onLoad` that does not call `actions.openTemplates()` to
  keep it closed.
- Until the initial load finishes, auto-save waits and `save()` resolves `'error'` without
  sending data. Save from `onLoad` or later.
- With `strategy: 'api'`, a successful load response replaces the `name`, `initialNodes`,
  `initialEdges` and `layoutDirection` props instead of being laid over them, so a field the
  response leaves out falls back to its default. The props apply only when the response has no body or the load
  fails. Return those fields from the load endpoint, or set them in `onLoad` with
  `setWorkflowName` and `setLayoutDirection`.

```tsx
<WorkflowBuilder.Root
  name="Order approval"
  onLoad={({ isEmpty, loadFailed, actions }) => {
    if (isEmpty && !loadFailed) {
      // Seed the diagram instead of offering the template selector.
    }
  }}
/>
```

### The restore message

The "Saved data has been restored" snackbar shows only when the SDK restored a saved diagram
itself: one read from localStorage or returned by the `api` strategy's `load` endpoint. A starting
diagram from `initialNodes` / `initialEdges` loads without it, and the `props` strategy never
shows it. An app that wants the message with `props` shows its own, for example with
`showSnackbar`.

### A failed `api` load

After a failed `api` load (a non-2xx status, a network error or a body that is not JSON), the
editor no longer opens the template selector and refuses to save for the rest of that
`<WorkflowBuilder.Root>` mount, so it can no longer overwrite the workflow on the server that it
could not load. A manual save shows the save error.

Read `loadFailed` in `onLoad` to tell the user and offer a reload: a new Root mount loads again.

### Actions after Root unmounts

Actions from `useWorkflowBuilderActions()` do nothing once their `<WorkflowBuilder.Root>`
unmounts, and `save()` then resolves `'error'` without sending data. In 3.0 they kept changing the
editor store and saving. Call them only while their Root is mounted, and take new actions from the
next Root mount.

## Read-only mode

In read-only mode `setLayoutDirection`, `toggleLayoutDirection` and `openImport` from
`useWorkflowBuilderActions()` do nothing, Import in the workflow menu is disabled, and the template
selector, including the welcome one on an empty diagram, does not open. An Import window or
template selector already open when read-only mode switches on stays open, and confirming it
closes it without changing the diagram. Leave read-only mode before changing the layout direction,
importing or opening the templates.

## Palette

### Node definitions load when Root mounts

Node definitions are read once, when `<WorkflowBuilder.Root>` mounts, instead of each time the
palette mounts. A layout that mounts `<WorkflowBuilder.Palette />` only after its `nodeTypes`
arrive, or that registers a `getPaletteData` decorator after the Root mounted, now shows an empty
palette. Mount the Root once the node types are ready, or give it a `key` that changes with them,
and register decorators through `plugins`:

```tsx
return nodeTypes ? <WorkflowBuilder.Root key={catalogVersion} nodeTypes={nodeTypes} plugins={plugins} /> : null;
```

## Editor header and properties panel

### Export, Import and the toggles

Export and Import moved from the ⋮ menu to the workflow menu next to the workflow name, and the
read-only and theme toggles are a `SegmentPicker` each instead of an `IconSwitch`. Update user
guides and UI tests that open Export or Import from the ⋮ menu or look for the toggles as
switches.

**What is stable about built-in controls.** The contract is the `builtInControls` keys, the
actions and the state. Where a built-in control sits and how it looks can change in a minor
release. An app that needs a fixed layout hides the control with its key and renders its own.

### The properties panel header label

`headerLabel` on `WorkflowBuilderPropertiesPanelProps` (`PropertiesBarProps` in 3.0) is shown only
while nothing is selected;
with a selection the header shows the selected node or edge, and `headerLabel` still names the
panel region for screen readers. Render own header text that must stay visible with
`PropertiesPanelHeaderContent`.

### The header wraps below 768px

Below a 768px container width the editor header wraps to two rows, so it is taller than one
row.

## Forms and editors

### `RichText` keeps only inline formatting

The `RichText` form element sanitizes its `text` with DOMPurify and keeps only inline formatting
(`b`, `strong`, `i`, `em`, `u`, `s`, `code`, `br`) and links (`a` with `href`, `target` and
`rel`). Other tags, such as `p`, `ul` or `img`, and every other attribute, such as `class` or
`style`, are removed. Split block content into several `RichText` or `Label` elements.

### Form options that had no effect

Uischema options that no renderer read are removed from the types: `inputType` on a `Text`
element, `variant` on a `MessageOnError` element, and `required`, `size` and `variant` on a
`RichText` element. They never changed the form, so delete them from your uischemas.

### Form labels have one size

`size` is removed from the `Label` uischema element and from the `FormControlWithLabel`
component: a form label has one text size. Delete the option. To emphasise a `Label` element,
set `variant: 'title'`. Every label is 12px, as `size: 'large'` was in 3.x.

### Ace worker

The SDK's code editor in the Import and Export windows no longer starts an Ace web worker, which
a Content Security Policy without `worker-src blob:` reported as a violation. Once it first loads,
it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's
`ace-builds` instance gets no Ace worker in its own editors. Set `useWorker: true` on those
editors.

### Validation error paths

The form validator reports `instancePath` as a plain JSON Pointer, as Ajv does, instead of
percent-encoded, so a validation error on a field whose name has a space, a non-ASCII letter or
`%` now marks that field in the form. If you decoded `instancePath` yourself, remove that step.

### Variable references and blank text in form validation

The form no longer validates a value that is one whole `{{…}}` variable reference, such as
`{{global.email}}` in an `email` field: the engine resolves it at run time, so the form cannot know
it. Blank text counts as a missing value, so a required field holding only spaces is reported as
missing.

## Date and time values

A `date`, `datetime` or `time` picked in a `VariableDynamic` control, a condition row or a
global variable is stored as zone-less wall time: the day and clock as written, the same for
every viewer. 3.0.0 stored an instant instead. The `DatePicker` form control does not change,
see the end of this section.

| Type       | 3.0.0 stored                                                   | 4.0 stores         |
| ---------- | -------------------------------------------------------------- | ------------------ |
| `date`     | `YYYY-MM-DDTHH:mm:ss.sssZ`, the author's midnight moved to UTC | `YYYY-MM-DD`       |
| `datetime` | `YYYY-MM-DDTHH:mm:ss.sssZ`, the picked clock moved to UTC      | `YYYY-MM-DDTHH:mm` |
| `time`     | not available                                                  | `HH:mm`            |

A date picker has no clock, so an instant lands on another day in another zone; with wall
time the author and every reader see the same day and clock. Values that come from outside
a workflow (an upstream output declared as `format: 'date-time'`) keep their zone and stay
instants. When a condition compares a set value with an instant, the worker reads the set
value in the workflow zone, which is UTC for now. A bare time that arrives with a zone is
compared as the clock written in it, without conversion.

Declare the properties these pickers write as `type: 'date'`, `type: 'datetime'` or
`type: 'time'` in the node schema, inside nested objects too. The SDK validates them itself
and accepts a variable reference in their place. `type: 'string'` with `format: 'time'`
rejects the stored `HH:mm`, which has no seconds, and with `format: 'date-time'` it rejects
the stored `datetime`, which has neither seconds nor a zone.

### Who is affected

Values picked in 3.0.0 sit in two places of a saved workflow:

- the right-hand value (`y`) of a condition row in a `DynamicConditions` or
  `DecisionBranches` control, for example `decisionBranches[0].conditions[1].y`;
- the `defaultValue` of a global variable of type `date` or `datetime`.

Version 4.0 does not convert them: it cannot know the zone they were picked in. It reads the
clock written in the string and drops the offset, so each value shows off by its author's UTC
offset at the time. A date picked as 15 January 2024 in Warsaw was stored as
`2024-01-14T23:00:00.000Z`, so a `date` now reads as 14 January and a `datetime` as
14 January, 23:00.

When a workflow with such values loads, the editor logs one warning naming the count, up to
three locations and the marker of this section:

```text
[@workflowbuilder/sdk] 1 date/datetime value(s) were saved by SDK 3.0 as UTC instants (YYYY-MM-DDTHH:mm:ss.sssZ). 4.0 shows the clock written in them, so each is off by its author's UTC offset: node 7c9e6679-7425-40de-944b-e07fc1f90ae7 · decisionBranches[0].conditions[1].y. Re-pick each in the editor or convert the stored data once, see https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#date-and-time-values (migration: zone-less-date-time)
```

### What to do

- Re-pick each listed value in the editor. Saving writes the new shape, and the warning
  stops once no instant is left.
- Or convert the stored JSON once, when you know the zone the values were picked in: parse
  the instant, format it in that zone as `YYYY-MM-DD` for a `date` or `YYYY-MM-DDTHH:mm`
  for a `datetime` (`Intl.DateTimeFormat` with `timeZone`, or `date-fns-tz`), and write it
  back. The SDK ships no helper for this on purpose: only you know the zone.
- Code that read these values with `new Date(value)` no longer gets the picked moment: a
  `datetime` parses as local time, a `date` as midnight UTC and a `time` as an Invalid Date.
  Read the stored shape instead of treating it as an instant.

A field that you move from the `DatePicker` form control to `VariableDynamic` carries the
same caveat for the values it already holds. `DatePicker` keeps writing `Date#toString()`
strings in 4.0, and the warning does not cover them.

## Custom errors shown through `globalControls`

The `MessageOnError` entry of `globalControls` listens on `#/properties/customError`. In
3.0.0 it listened on `#/properties/missingPreviousVariable` and carried a default `text`.

A custom error written to `properties.customErrors` with
`instancePath: '/missingPreviousVariable'` still marks the node with the exclamation mark,
but its message no longer shows in the properties panel. Change the path:

```ts
data.properties.customErrors = [
  {
    instancePath: '/customError',
    message: i18n.t('your.custom.message'),
    schemaPath: '',
    keyword: '',
    params: {},
  },
];
```

The message comes from the error itself; a `MessageOnError` of your own can still set `text`
to override it.

## Nodes

### Node output schema

A node definition's `outputSchema` is now a JSON Schema per source handle. The flat
`properties` shape that 3.0.0 read is no longer read: a node that still has it offers no
variables to the nodes after it, and saved references to its variables show as missing until
the definition is rewritten. TypeScript reports most uses of the old shape, and the editor logs
one `console.warn` naming the node types still in it, ending with
`(migration: node-output-schema)`.

Rewrite each `outputSchema`:

| 3.0.0                                                        | 4.0                                                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `properties: { key: { type, label, description } }`          | `bySourceHandleType.settled: { type: 'object', properties: { key: { type, title, description } } }` |
| a key with dots, `'result.status'`                           | the same key, or nested `properties`, which also offer `result` itself as a variable                |
| `label`                                                      | `title`                                                                                             |
| `type: 'datetime'`                                           | `type: 'string', format: 'date-time'`                                                               |
| `type: 'date'`                                               | `type: 'string', format: 'date'`                                                                    |
| `variants: { name: { variantRule, properties } }`, an object | `variants: [{ variantRule, bySourceHandleType }]`, an array                                         |
| `variantRule: { dataPropertyName, dataPropertyValue }`       | `variantRule: { onlyIfPropertyNameEquals: { path, value } }`                                        |
| only the first matching variant applies                      | every matching variant applies, and their variables are merged                                      |

```ts
// 3.0.0
outputSchema: {
  type: 'default',
  properties: {
    status: { type: 'string', label: 'Status' },
    errorMessage: { type: 'string', label: 'Error message' },
  },
}

// 4.0
outputSchema: {
  type: 'default',
  bySourceHandleType: {
    settled: {
      type: 'object',
      properties: {
        status: { type: 'string', title: 'Status' },
        errorMessage: { type: 'string', title: 'Error message' },
      },
    },
  },
}
```

In 3.0.0 only the first matching variant applied, so a variant without a rule at the end worked
as a fallback. Now it applies next to every other matching variant, and 4.0 has no rule for
"any other value". Replace the fallback with one variant per value it should cover, or keep it without
a rule and accept that its variables also appear next to the others:

```ts
// 3.0.0: `ok` is offered only when `channel` is not 'email'
outputSchema: {
  type: 'variant',
  variants: {
    email: {
      variantRule: { dataPropertyName: 'channel', dataPropertyValue: 'email' },
      properties: { messageId: { type: 'string', label: 'Message ID' } },
    },
    other: { variantRule: undefined, properties: { ok: { type: 'boolean', label: 'OK' } } },
  },
}

// 4.0: `ok` is offered only for 'sms'; add a variant like it for every other `channel`
outputSchema: {
  type: 'variant',
  variants: [
    {
      variantRule: { onlyIfPropertyNameEquals: { path: 'channel', value: 'email' } },
      bySourceHandleType: {
        settled: { type: 'object', properties: { messageId: { type: 'string', title: 'Message ID' } } },
      },
    },
    {
      variantRule: { onlyIfPropertyNameEquals: { path: 'channel', value: 'sms' } },
      bySourceHandleType: {
        settled: { type: 'object', properties: { ok: { type: 'boolean', title: 'OK' } } },
      },
    },
  ],
}
```

`settled` gives the variables to every source handle, as 3.0.0 did. To give a handle its own
variables, use `bySourceHandleType.success` and `bySourceHandleType.error` (a handle whose id
contains `error`), or `bySourceHandle.<handleId>`. Variable references keep their form,
`{{nodes.<nodeId>.result.status}}`, so saved workflows need no change once the definitions are
rewritten. See
[Use Variable Picker](/guides/use-variable-picker/) for the full format.

The conditions dialog offers operators by the type of the variable on the left, and the output
schema now gives each variable a type.

### Node spacing, width and stroke

Built-in node templates and `NodePanel` draw nodes 258px wide instead of 241px,
with 30px body rows, and a collapsed node measures as header-only. The width is `16.125rem`, so
it scales with the root font size.

- `--wb-public-node-padding` sets only the horizontal body padding, not the header, and
  `--wb-public-node-gap` sets only the gap between body children. Set the vertical body padding
  with the new `--wb-public-node-body-padding-block`, and the header spacing with
  `--wb-public-node-header-padding-block`, `--wb-public-node-header-padding-inline` and
  `--wb-public-node-header-gap`, on the node (`NodePanel.Root`) or an ancestor, so the header
  ports stay centred.
- Palette entries keep 241px: the palette sets its own `--wb-public-node-width`, so a value on
  `.workflow-builder-root` no longer resizes them.
- The node stroke is an inset `outline` instead of a `border`, so the node keeps its size. A rule
  that set `border` or `border-color` on the node no longer changes the stroke; set
  `outline-color` instead.

### Node icons

The node icon is a 36px square with an 18px glyph (46px and 24px before), and the new
`--wb-public-node-icon-glyph-size` sets the glyph.

- In a custom node template render the icon inside `NodeIcon` with `size="inherit"` instead of
  `size="large"`, so the glyph takes its size from the icon tile. With `@workflowbuilder/ui` on its own, render
  an icon sized in `em` inside `NodeIcon`, for example the library's `Icon`, otherwise it keeps its own
  size and the header ports are not centred on it.
- `--wb-public-node-icon-padding` defaults to 9px (`0.5625rem`) and now includes the 1px tile
  border; add 1px to a custom value to keep the old size.
- `--wb-public-node-icon-container-border-color` colors the tile border only while the icon is
  disabled; otherwise the 1px border is transparent.

### `nodeId` on `getHandleId`

`getHandleId` no longer takes `nodeId`. The option was already ignored in 3.0, because a handle id
is local to its node: remove it where you pass it.

### `isConnecting` on node templates

`WorkflowBuilderNodeTemplateProps` (`WorkflowNodeTemplateProps` in 3.0) and the built-in node
templates no longer take `isConnecting`,
which they never read: remove it where you pass it.

## Edges

### Edge width, hit area and hover

Edges are 1px in every state, selected included.

- `--wb-public-edge-stroke-width-select` is gone; set `--wb-public-edge-stroke-width` for a
  thicker line.
- `--wb-sdk-edge-clickable-border-width` is gone; the hit area width comes from
  `--wb-public-edge-hit-width` (default `12`, `20` keeps the previous one).
- Keyboard focus shows the select colour, except during and after a run, when the status colour
  wins.
- `useLabelEdgeHover` takes only `id` and returns only `hovered` and the label handlers, no
  `style`. In a custom edge pass `state` and `hovered` to `OptionalEdgePath`, which draws the
  path; see [Build a plugin](/guides/build-a-plugin/).

### Edge stroke tokens

`--wb-ds-canvas-edge-stroke-bold` and `--wb-ds-canvas-edge-stroke-critical` are removed, and
`--wb-ds-canvas-edge-stroke-regular` is 1px instead of 2px, so an edge label's border is 1px,
also when selected (2px and 3px before).

| Previous value                        | Use                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| `--wb-ds-canvas-edge-stroke-bold`     | `var(--wb-ds-size-37)` (3px)                                                  |
| `--wb-ds-canvas-edge-stroke-regular`  | `var(--wb-ds-size-25)` (2px)                                                  |
| `--wb-ds-canvas-edge-stroke-critical` | `var(--wb-ds-colors-red-500)` in Light, `var(--wb-ds-colors-red-400)` in Dark |

To keep the previous label borders:

```css
.workflow-builder-root {
  --wb-public-edge-label-border-size: var(--wb-ds-size-25);
  --wb-public-edge-label-border-size-selected: var(--wb-ds-size-37);
}
```

### `icon` on `EdgeLabel`

The SDK's `EdgeLabel` no longer takes `icon`, which it never rendered: remove it where you pass
it. To show an icon in the label, pass it in `content`.

## UI library

`@workflowbuilder/ui` 2.0.0 names its props one way, so the same word means the same thing on
every component. TypeScript reports each old name. Public CSS variables keep their names, also
where a prop value changed.

### Sizes

Every size uses one scale of short codes, and the prop is always `size`:

| 1.0.0           | 2.0.0    |
| --------------- | -------- |
| `'extra-large'` | `'xl'`   |
| `'large'`       | `'l'`    |
| `'medium'`      | `'m'`    |
| `'small'`       | `'s'`    |
| `'extra-small'` | `'xs'`   |
| `'xx-small'`    | `'xxs'`  |
| `'xxx-small'`   | `'xxxs'` |

This covers `SIZES`, `Size`, `ItemSize`, `SelectorSize`, `EdgeLabelSize`, `EDGE_LABEL_SIZES`,
`Avatar` and `SegmentPicker`. Three props change with it:

- `DatePicker` takes `size` instead of `inputSize`.
- `Modal` takes `size="m" | "l"` instead of `"regular" | "large"`.
- `MenuItemProps` has no `size`: `Menu` sizes its rows.

`Avatar` takes only `s`, `m`, `l` and `xl`. Defaults are unchanged (`m`, `Avatar` `xl`). `ITEM_SIZES` and `SELECTOR_SIZES` list the values of
`ItemSize` and `SelectorSize`. Public CSS variables keep their size words, for example
`--wb-public-checkbox-size-extra-small` styles `size="xs"`.

### Tone

`Snackbar` and `Status` take `tone` with the design system's values:

| 1.0.0                             | 2.0.0                            |
| --------------------------------- | -------------------------------- |
| `Snackbar` `variant`              | `tone`                           |
| `Snackbar` `variant="error"`      | `tone="critical"`                |
| `SnackbarType`, `SnackbarVariant` | `SnackbarTone`, `SNACKBAR_TONES` |
| `Status` `status="invalid"`       | `tone="critical"`                |
| `ValidationStatus`                | `StatusTone`                     |

The CSS variables keep their names: `--wb-public-snackbar-error-*` styles `tone="critical"` and
`--wb-public-status-invalid-*` styles `Status`.

In the SDK, `showSnackbar` takes `tone` instead of `variant`, with the same values: replace
`variant: 'error'` with `tone: 'critical'`, and `variant` with `tone` for the other values.

### Boolean props

Boolean props name the state without an `is` prefix:

| Component                                   | 1.0.0          | 2.0.0        |
| ------------------------------------------- | -------------- | ------------ |
| `Button`                                    | `isLoading`    | `loading`    |
| `NavButton`                                 | `isSelected`   | `selected`   |
| `EdgeLabel`, `useEdgeStyle`                 | `isHovered`    | `hovered`    |
| `NodePanel.Content`, `NodePanel.Handles`    | `isVisible`    | `visible`    |
| `NodeAsPortWrapper`                         | `isConnecting` | `connecting` |
| `Input`, `TextArea`, `Select`, `DatePicker` | `isRequired`   | `required`   |

`required` also adds the label marker. Two props that repeated another one are gone:

- `Select` and `DatePicker` take `state="critical"` instead of `error`.
- `Snackbar` shows its close button whenever `onClose` is set, so drop `close` and leave
  `onClose` out to hide the button.

### Open state

`Accordion`, `Collapsible` and `Tooltip` name their open state `open`, `defaultOpen` and
`onOpenChange(open)`, as Base UI does:

| Component     | 1.0.0             | 2.0.0                |
| ------------- | ----------------- | -------------------- |
| `Accordion`   | `isOpen`          | `open`               |
| `Accordion`   | `onToggleOpen`    | `onOpenChange(open)` |
| `Collapsible` | `isExpanded`      | `open`               |
| `Collapsible` | `defaultExpanded` | `defaultOpen`        |
| `Collapsible` | `onToggle`        | `onOpenChange(open)` |
| `Tooltip`     | `initialOpen`     | `defaultOpen`        |

Defaults are unchanged: `Accordion` starts open, `Collapsible` closed.

### Shape

`shape` is the geometry and `variant` the style, as on `Button`:

- On `NavButton` and `Menu.TriggerButton` replace `variant="round"` with `shape="round"` and
  drop `variant="square"`, which is the default `shape`. `variant` and `NAV_BUTTON_VARIANTS` now
  hold `'default' | 'plain'`, and the new `NavButtonShape` / `NAV_BUTTON_SHAPES` hold
  `'square' | 'round'`.
- On `SegmentPicker` replace `shape="circle"` with `shape="round"`.
  `--wb-public-segment-picker-circle-border-radius` keeps its name and styles `shape="round"`.

### Value handlers

Controls that report a value use Base UI's handler names, so an old handler stops compiling
instead of receiving its arguments swapped:

| Component                 | 1.0.0                      | 2.0.0                             |
| ------------------------- | -------------------------- | --------------------------------- |
| `Select`, `SegmentPicker` | `onChange(event, value)`   | `onValueChange(value, event)`     |
| `DatePicker`              | `onChange(value)`          | `onValueChange(value)`            |
| `Switch`, `IconSwitch`    | `onChange(checked, event)` | `onCheckedChange(checked, event)` |

`Checkbox`, `Radio`, `Input` and `TextArea` keep the native `onChange(event)`.

### Held `NavButton`

A held `NavButton`, `Menu.TriggerButton` included, shows the Pressed look instead of the
brand-filled Active look, so a click no longer flashes Active. The editor header's buttons and
menu triggers follow. `--wb-public-nav-button-background-color-active` and
`--wb-public-nav-button-color-active` are removed: restyle the held state with
`--wb-public-nav-button-background-color-pressed` and `--wb-public-nav-button-color-pressed`.

### `Menu` radio items

A `Menu` item renders as a radio item only when it defines `selected`. In 1.0.0, one item with
`selected` made every item of the menu a radio item. Give every item of a selectable group
`selected`, `true` or `false`:

```tsx
const items: MenuItemProps[] = [
  { label: 'Compact', selected: density === 'compact', onClick: () => setDensity('compact') },
  { label: 'Comfortable', selected: density === 'comfortable', onClick: () => setDensity('comfortable') },
  { type: 'separator' },
  { label: 'Reset view', onClick: resetView },
];
```

### `Accordion` without `icon`

`Accordion` no longer accepts `icon`. The component never rendered it, so remove the prop.

## Style boundary between the editor and the host page

Version 4.0 draws a boundary between the editor's styles and the host page's. In 3.x the SDK
wrote `data-theme` to `<html>`, reset `<body>`, and kept its component rules in a
cascade layer that any plain host rule could beat. In 4.0 the SDK writes nothing to `<html>` or
`<body>` apart from one popup container (a `display: contents` element that carries the editor's
class and theme), one hidden `<textarea>` that auto-growing text areas measure with and, while a modal is open, Base UI's scroll lock; its rules are scoped to the editor's element with enough weight to survive
host resets such as Bootstrap's reboot, Tailwind's preflight or `button { all: unset }`.

This section covers the host page, `--wb-*` overrides, custom CSS, code that reads the editor's
theme, and `@workflowbuilder/ui` used on its own.

### Give the editor a sized parent

The SDK no longer sets `margin`, `overflow` or `background-color` on `<body>`, and the canvas no
longer sizes itself to the window. The editor fills its parent, so the parent needs a height, or
the editor renders 0px tall: the page is blank and the SDK logs nothing. The only hint is a React
Flow warning that the `parent container needs a width and a height to render the graph`, and React
Flow prints it in a development build only. If your page
background came from the SDK, set it yourself. The same goes for the other page-wide rules 3.x shipped: themed scrollbars (`::-webkit-scrollbar`),
`button { cursor: pointer }` and the hidden spinners on number and time inputs now apply inside
the editor only. For a full-window editor:

```css
html,
body,
#root {
  height: 100%;
}

body {
  margin: 0;
}
```

For an editor inside a panel, give that panel a height instead (`height: 600px`, a flex or grid
track) and leave the page alone. In a custom layout the same applies to the element around
`<WorkflowBuilder.Canvas />`: the canvas fills it.

The editor element is now a real box with `position: relative` and `overflow: hidden`, where
3.x laid its children out against the page. Absolutely positioned content inside
`<WorkflowBuilder.Root>` (custom layouts, plugin overlays) is placed against the editor and
clipped at its edges. Render anything that must reach past the editor through a portal, or use
`position: fixed`.

### Move variable overrides to `.workflow-builder-root`

Theme and component variables now live on the editor's element, not on `:root`. An override
written on `:root` for 3.x is ignored by 4.0, because the editor's own value sits closer to the
elements that use it:

```css
/* 3.x */
:root {
  --wb-public-font-family: 'Inter', sans-serif;
}

/* 4.0 */
.workflow-builder-root {
  --wb-public-font-family: 'Inter', sans-serif;
}
```

This applies to `--wb-public-*` and to the themed `--wb-ds-*` tokens (those that differ between
light and dark). Primitives (`--wb-ds-colors-*`, `--wb-ds-space-*`, `--wb-ds-size-*`,
`--wb-ds-radius-*`, …) are the exception and stay on `:root`: the canvas geometry tokens declared
there read the spacing, size and radius primitives, so a primitive set on
`.workflow-builder-root` does not reach node and edge geometry. The editor's popups (menus,
selects, tooltips, modals, date pickers) render in a container that carries the same class, so
one `.workflow-builder-root` block reaches them too. The override wins whatever the stylesheet order, because the editor's defaults sit
in a cascade layer and yours do not. Two variables are the exception: the palette sets
`--wb-public-node-width` and the properties header sets `--wb-public-node-icon-padding` on their
own elements, so a value on `.workflow-builder-root` does not reach them.

That layer is now `wb-ui.base` (3.x used `ui.base` and `ui.component`), so it no longer collides
with a host layer named `ui`. If your CSS names `ui`, `ui.base` or `ui.component` in an `@layer`
statement, rename it or drop it: plain unlayered CSS beats the editor's defaults.

To follow your own theme, keep it on `:root` and bridge the values you want on the editor's
element. They flow in by inheritance and update when your theme changes:

```css
:root {
  --acme-font: 'Inter', sans-serif;
  --acme-canvas: #f4f6fb;
}

.workflow-builder-root {
  --wb-public-font-family: var(--acme-font);
  --wb-public-background-color: var(--acme-canvas);
}
```

### Select the theme with `data-wb-theme`

The SDK no longer writes `data-theme` to `<html>`. It sets `data-wb-theme="light"` or
`"dark"` on its own element and on the popup container. Selectors such as
`html[data-theme='dark'] .my-node` stop matching; use `[data-wb-theme='dark'] .my-node`.

A host that sets `data-theme` on `<html>` itself can keep it for its own purposes; the editor
no longer reads it. To drive the editor's theme from your app, pass the `theme` prop. It makes
the theme controlled: the editor shows that value and does not store its own. Add
`onThemeChange` to hear the editor's theme toggle:

```tsx
<WorkflowBuilder.Root theme={theme} onThemeChange={setTheme}>
```

Without `onThemeChange`, the theme is fixed at the value you pass.

A host that draws its own screens outside the Root, such as a loading screen or an error
boundary, has no editor element to read the theme from. Control the theme with `theme` and
`onThemeChange`, so the value is yours to use there.

### Removed and renamed tokens, and `<html lang>`

Chip color tokens now come in `bg` / `fg` pairs. A `var()` of an old name
resolves to nothing, so rename your overrides:

| Old                                      | New                                   |
| ---------------------------------------- | ------------------------------------- |
| `--wb-ds-components-chips-solid`         | `--wb-ds-components-chips-bg-solid`   |
| `--wb-ds-components-chips-solid-text`    | `--wb-ds-components-chips-fg-solid`   |
| `--wb-ds-components-chips-inset-outline` | `--wb-ds-components-chips-fg-outline` |

Three canvas edge stroke tokens changed as well; see [Edge stroke tokens](#edge-stroke-tokens).

**`--wb-ds-*` names are no longer part of the supported contract.** The 3.0 guide listed them as
safe to override. From 4.0 they are generated from the design tokens and can change in a minor
release; `--wb-public-*` is the contract. Existing `--wb-ds-*` overrides keep working, but check
them after each upgrade.

The SDK also stops writing `lang` to `<html>`. It sets `lang` on its own element and on the popup
container, from the language the editor resolved. If your page relied on the SDK for the document
language, set `<html lang="…">` yourself.

### Overriding editor internals

In 3.x any plain host rule beat the editor's layered rules, so `.my-app button { … }` could
restyle the editor's buttons by accident, and a reset could break them. In 4.0 every rule the
SDK and the UI library author carries the weight of one id selector, so plain host rules, resets
included, no longer reach them. If your 3.x CSS restyled editor elements with plain class rules on
purpose, those rules are now ignored; re-target them as shown below. Inherited text properties set
on a host ancestor (`text-align`, `font-weight`, `cursor`, `scrollbar-color`, …) also stop at the
editor's edge, including for your own content rendered inside it. The bundled third-party
stylesheets (React Flow's canvas, react-day-picker's calendar) keep their own selectors' weight, so
a host rule with a class and an element, such as `.app button { … }`, can still reach those
internals.

Variables remain the supported way to change the look. When you need to override an editor
element directly, use an id of your own plus the editor's class written twice, or `!important`:

```css
#app .workflow-builder-root.workflow-builder-root .my-node-title {
  font-weight: 700;
}
```

That selector beats the SDK's single-class rules and every UI rule with up to two class-level
selectors (classes, attributes, states such as `:hover`), in any order. Against an SDK rule with
more class-level selectors than the part of your selector after the root classes, add the root
class once more for each extra one, or use `!important`. Popups (menus, selects, tooltips, modals, date pickers) render in a
container under `<body>`, outside `#app`, so this selector does not reach them; use `!important`
for an element inside a popup.

The same rule applies to a class you pass through `className` to the UI library's Button, Checkbox
or Radio. 4.0 restates their `margin`, `min-width` and `min-height` to block host resets, so a plain
`.save-button { margin-top: 1rem }` no longer reaches them; write it as
`#app .workflow-builder-root.workflow-builder-root .save-button { … }`. Icons that use
`fill="currentColor"` are restated the same way, shapes inside them included, so tint them
through `color`; a direct `fill` or `stroke` on such an icon or on its paths (`.my-icon path { fill: red }`) needs the id form too.
To colour single shapes without a rule, give the shape its own `fill` attribute or an inline style.

Stylesheet order never decides between an SDK component rule and a UI rule. The SDK rule wins unless
the UI rule has two or more class-level selectors more than it, and that UI rule then wins in any
order too. SDK 4.x bundles one `@workflowbuilder/ui` 2.x release. When your own copy is a different
version, what both copies declare under the same selector (token and variable defaults, the
`wb-text-*` typography classes) follows whichever copy loads later.

Class names inside the editor are generated and can change between releases, so prefer your
own classes, for example on custom node templates, as the target.

### Use `@workflowbuilder/ui` on its own

The UI library's rules are scoped the same way. Components rendered outside
`<WorkflowBuilder.Root>` need an ancestor with the class and a theme:

```html
<div class="workflow-builder-root" data-wb-theme="light">
  <!-- @workflowbuilder/ui components -->
</div>
```

The wrapper paints the theme's surface and text colour; set `--wb-public-root-background-color`
and `--wb-public-root-color` on it to change them.

Popups render under `<body>` by default, outside that wrapper. Give them a container with the
same class and theme, and pass that element to `PortalContainerProvider` around your components
(example in the [UI Library overview](/ui-library/overview/#theming)). Inside
`<WorkflowBuilder.Root>` the SDK does both for you. An overlay of your own that you portal out of
the canvas (a `createPortal` to `document.body`) lands outside the editor and loses its tokens.
Portal it into the editor's container instead; `usePortalContainer` comes from `@workflowbuilder/ui`
(add it to your dependencies). It returns `null` while the container does not exist yet and
`undefined` outside a provider, so check it before portaling:

```tsx
import { usePortalContainer } from '@workflowbuilder/ui';

const container = usePortalContainer();
return container ? createPortal(overlay, container) : null;
```

### Known limits

- **Id selectors and `!important` in host CSS can still reach the editor.** A host rule with an
  id and a class, such as `#app .cta { … }`, ties with the UI library's single-class rules and
  wins over them when it loads later, but loses to the SDK's rules (an id alone, `#app button`,
  beats only the editor's base styles). On a page
  that loads Bootstrap's utility classes, which are `!important`, the variable text field takes
  Bootstrap's border colour and its suggestions list loses its padding.
- **Third-party internals keep their own weight.** React Flow's canvas and react-day-picker's
  calendar rules are bundled as they are, so a host rule with a class, such as
  `.app button { … }`, can still reach them. That includes layout: a rule that sets `position`,
  `display` or `transform` on every div under a class or an id, such as
  `.app div { position: relative }` or `#app div { display: block }`, misplaces the canvas's
  nodes, ports and edges. A bare `div { … }` or `* { … }` rule does not. Keep such rules out of
  the editor without adding weight: `.app div:not(:where(.workflow-builder-root *))`.
- **The editor follows the root font size.** Sizes are in `rem`, so a host that scales
  `html { font-size: 62.5% }` scales the editor with it. The editor is designed for the
  browser default of 16px.
- **Box sizing is a weak default in SDK content.** The editor applies `box-sizing: border-box`
  to its panels, custom nodes and plugin content with zero weight, so any host `box-sizing` rule
  wins there. The UI library's own components declare it at full weight.
- **Icon shapes with their own paint still take host rules.** The editor restates the colour of
  icons that use `fill="currentColor"`. A shape that carries a colour of its own in a `fill` or
  `stroke` attribute, as in multi-colour artwork, still takes a host rule like
  `svg path { fill: … }`.
- **Properties the editor leaves unset still come from the host.** The editor's rules win only
  for what they declare; a host rule such as `p { line-height: 2 }` or `span { font-weight: 300 }`
  still applies to editor text that sets neither. The same holds for bare tag rules on boxes and
  SVG: `div { border: … }` frames the editor's layout boxes, and `svg { max-width: 50% }` or
  `rect { fill: … }` reaches the canvas background.

### SCSS and Angular

Custom properties pass through SCSS unchanged. To use an SCSS variable as the value,
interpolate it: `--wb-public-font-family: #{$font-stack};`.

In Angular, write the `.workflow-builder-root { … }` block in a global stylesheet (for
example `styles.scss`) or in a component with `ViewEncapsulation.None`. With the default
emulated encapsulation Angular rewrites the selector to
`.workflow-builder-root[_ngcontent-…]`, which the React-rendered editor element never
carries, so the block would match nothing.

## What looks different

These changes need no action. They are listed so that a screenshot test or a user guide that
shows the 3.0 editor does not come as a surprise.

- **Editor header.** The header adapts to its own width: on a narrow header a ⋮ menu collects
  Clean up and Light / Dark.
- **Properties panel header.** It shows the selected node's icon, label and type label, or the
  selected edge's icon, label and "Link", with the collapse toggle on the right.
- **Node icons.** A node definition's `accent` colors the icon on the canvas and in the palette,
  and the AI Agent icon uses the `violet-gradient` accent. A node without an `accent` shows its
  icon on a blue-tinted tile.
- **Node spacing and colors.** Node headers, bodies and rows use new spacing. In Dark,
  status text and icons use stronger colors and the node outline moves from gray-600 to
  gray-650. The warning, critical and success badges on nodes have new colors.
- **Validation status.** The validation status on a node sits in the node's corner instead of
  its body.
- **Layout spacing.** The default layout's outer spacing (canvas edge, header and panel gaps) is
  `0.75rem` instead of `1rem`. Set `--wb-public-layout-spacing: 1rem` to keep the previous
  spacing. The editor header is 58px tall instead of 62px, so the palette and the properties
  panel start 82px below the editor's top edge instead of 94px. An overlay placed against them
  with a fixed offset needs the new value.
- **Chips, snackbars and edges.** The outline Chip, the Snackbar borders and the Dark edge strokes
  use new design system colors.
- **Popups.** Menu and Select popups get a 1px subtle border, themeable with
  `--wb-public-list-box-border-color`. The variable suggestions list takes the same border,
  radius and shadow. The Date Picker dropdown uses the subtle stroke and the
  `--wb-ds-shadow-ui-m-*` shadow, and its selected day and today are readable in both themes.
- **Text fields.** Input, Text area, Select and Date Picker trigger borders get stronger on hover
  instead of fading. The Date Picker trigger reads `--wb-public-input-root-border-color-hover`,
  so an override of it also restyles the Date Picker.
- **Field text and height.** `Input`, `Select` and `DatePicker` use the Body text styles and no
  longer crop the bottom of letters such as g, p and y. Each size has an exact height of 42, 36,
  32 or 28px, so an `Input` or a `Select` is 2 to 4px lower. Form labels are 12px instead of 10px,
  so a field with a label is up to 6px taller. `--wb-public-input-height-*` is now that exact
  height, not a minimum, and a larger vertical `--wb-public-input-padding-*` no longer grows the
  field: raise `--wb-public-input-height-*` to make a field taller.
- **Multi-line variable fields.** A `VariableTextArea` field keeps room for its scrollbar even
  while the text fits (`scrollbar-gutter: stable`), so its text wraps one scrollbar width earlier
  than in 3.0. A browser that overlays its scrollbars reserves nothing.
- **Snackbars.** They fade in and rise 8px into place, and fade out where they stand, instead of
  sliding from the bottom of the viewport.
- **Small button icons.** Buttons in sizes `s` and `xs` show 14px icons instead of 18px and
  16px. Set `--wb-public-icon-size-s: var(--wb-ds-size-225)` and
  `--wb-public-icon-size-xs: var(--wb-ds-size-200)` to keep the previous icons.
- **Templates.** A template from the template selector snaps to the grid set in `reactFlowProps`
  (`snapToGrid`, `snapGrid`) instead of a fixed 18px, and templates added through a `getTemplates`
  plugin snap too.
- **Form fields.** A required text field emptied to blank or whitespace shows the required error.
  The Text control on an `integer` field shows a number input and stores a number instead of a
  string.
- **Select.** `Select` no longer calls `onValueChange` when the user picks the current value
  again.
- **Overrides with an id.** In releases after 4.0.0, a host override with an id that tied with an
  SDK rule, or beat it only by element names, loses to it in every load order. That covers
  `#app .workflow-builder-root .x`, `#app .workflow-builder-root .x > div`, a rule on the editor
  element itself (`#app .workflow-builder-root { … }`) and a doubled override against an SDK rule
  with a state such as `:hover`. Add the root class once more to each, as in
  `#app .workflow-builder-root.workflow-builder-root .x`; the result also works on 4.0.0 (see
  [Overriding editor internals](#overriding-editor-internals)).

One behaviour change needs no step but can surprise a custom form control: the properties form
mounts anew for each selected node, so a custom `jsonForm` renderer loses its local state and runs
its mount and unmount effects on every selection change.

## Where to go next

- [Configuring the editor](/guides/configuring-the-editor/) for `builtInControls` and the load and
  save behaviour.
- [Build a plugin](/guides/build-a-plugin/) for the `…Content` and `…MenuItem` components and for
  extending the editor from a plugin.
- [Theming](/get-started/theming/) for the override surface.
- [Design tokens](/ui-library/design-tokens/) for the token set.
- [Use the variable picker](/guides/use-variable-picker/) for the `VariableDynamic` control
  and the variable types behind the date and time values.
- [Upgrade to 3.0](/get-started/upgrade-to-3/) if you come from 2.3.0.
