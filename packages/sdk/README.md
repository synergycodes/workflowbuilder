# @workflowbuilder/sdk

React SDK for [Workflow Builder](https://www.workflowbuilder.io/), the open-source AI workflow orchestration framework. Embed a visual, flow-based workflow editor in your app; the [`@workflowbuilder/temporal`](https://www.npmjs.com/package/@workflowbuilder/temporal) plugin runs what people draw on your own Temporal.

[![npm version](https://img.shields.io/npm/v/@workflowbuilder/sdk.svg)](https://www.npmjs.com/package/@workflowbuilder/sdk)
[![license](https://img.shields.io/npm/l/@workflowbuilder/sdk.svg)](./LICENSE)

- **Docs:** <https://www.workflowbuilder.io/docs/overview/>
- **Live demo:** <https://app.workflowbuilder.io/>
- **Source:** <https://github.com/synergycodes/workflowbuilder>
- **Changelog:** [CHANGELOG.md](./CHANGELOG.md)

## What you get

An embeddable React SDK that ships a complete workflow editor. One compound component (`<WorkflowBuilder.Root>`) is the embed point. Behind it: a plugin architecture, three persistence strategies, a JsonForms-driven schema layer, i18n, theming tokens, and a diagram-template system. You bring node types and a save strategy. The SDK handles canvas, palette, connections, properties, and persistence.

Typical fit:

- Visual editors for AI agent workflows (LLM chains, tool calls, decision branches)
- Drag-and-drop node-based programming UIs
- ETL or data-pipeline designers
- BPMN-style process editors
- Any flow editor where you want JsonForms-driven node properties plus a swappable persistence layer

Battle-tested in production by teams shipping AI workflow products.

## Install

```bash
npm install @workflowbuilder/sdk @xyflow/react@12 zustand
```

Requires React 18 or 19. Everything else the SDK needs (JsonForms, i18next, immer, …) is a regular dependency and installs automatically. See [Peer dependencies](#peer-dependencies) below.

## Upgrading

Moving from 3.x to 4.0? See the [4.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/): it covers every change that needs action, from the renamed and removed API to the style changes (the editor now needs a sized parent, and `--wb-*` overrides move to `.workflow-builder-root`).

Moving from 2.3.0 to 3.0? See the [3.0 upgrade guide](https://www.workflowbuilder.io/docs/get-started/upgrade-to-3/).

## Quick start

```tsx
import { WorkflowBuilder } from '@workflowbuilder/sdk';

import '@workflowbuilder/sdk/style.css';

export function App() {
  return <WorkflowBuilder.Root name="my-workflow" />;
}
```

The editor fills its parent, so the parent needs a height. For a full-window editor, add to your global stylesheet:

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

The editor renders with the default layout (editor header, palette, canvas, properties panel) and persists state to `localStorage` automatically (the default `integration` strategy). The palette is empty until you pass `nodeTypes` — see [`<Root>` props](#workflowbuilderroot-props), the [Add a custom node type guide](https://www.workflowbuilder.io/docs/guides/add-a-custom-node/), and the [node schemas reference](https://www.workflowbuilder.io/docs/node-schemas/) for how to design the data and UI schemas.

Copy-paste-ready node definitions live in the source repo at [`apps/demo/src/app/data/nodes/`](https://github.com/synergycodes/workflowbuilder/tree/main/apps/demo/src/app/data/nodes). They describe steps for the editor only: nothing in the repo executes them, so a run needs an executor you write. Each folder is a self-contained node type with 4 files (`<name>.ts`, `default-properties-data.ts`, `schema.ts`, `uischema.ts`) plus an optional `output-schema.ts` that declares what downstream nodes can reference. Available examples: `trigger`, `action`, `decision`, `conditional`, `delay`, `notification` and `ai-agent`, each documented on the [built-in nodes reference](https://www.workflowbuilder.io/docs/nodes/), and `multi-port`, which also needs the [node template](https://github.com/synergycodes/workflowbuilder/tree/main/apps/demo/src/app/components/multi-port-node) the demo registers through `nodeTemplates`. Drop the folder into your app, import the node definition, pass it to `nodeTypes`, and register the icons it names (see [Icons](#icons)).

## Compose a custom layout

Pass subcomponents as children to skip the default layout and place each part where you want it. The canvas fills the element around it, so the layout has to give that element a height:

```tsx
<WorkflowBuilder.Root nodeTypes={myNodeTypes}>
  <div className="editor-layout">
    <header>
      <WorkflowBuilder.EditorHeader />
    </header>
    <aside>
      <WorkflowBuilder.Palette />
    </aside>
    <main>
      <WorkflowBuilder.Canvas />
    </main>
    <aside>
      <WorkflowBuilder.PropertiesPanel />
    </aside>
  </div>
</WorkflowBuilder.Root>
```

```css
.editor-layout {
  display: grid;
  grid-template:
    'header header header' auto
    'palette canvas properties' minmax(0, 1fr) / auto 1fr auto;
  height: 100%;
}
.editor-layout > * {
  min-height: 0;
}
.editor-layout > header {
  grid-area: header;
}
.editor-layout > aside:first-of-type {
  grid-area: palette;
}
.editor-layout > main {
  grid-area: canvas;
}
.editor-layout > aside:last-of-type {
  grid-area: properties;
}
```

To add custom overlays alongside the default layout, mount it explicitly:

```tsx
<WorkflowBuilder.Root nodeTypes={myNodeTypes}>
  <WorkflowBuilder.DefaultLayout />
  <MyToastBanner />
</WorkflowBuilder.Root>
```

Each subcomponent is also exported under a named alias (`WorkflowBuilderEditorHeader`, `WorkflowBuilderPalette`, `WorkflowBuilderCanvas`, `WorkflowBuilderPropertiesPanel`, `WorkflowBuilderDefaultLayout`) for consumers who prefer the classic style.

If you omit `<WorkflowBuilder.EditorHeader />`, read state with [`useWorkflowBuilderState()`](https://www.workflowbuilder.io/docs/api/hooks/useworkflowbuilderstate/) and trigger save / import / export / settings / templates / loading a workflow of your own / read-only / theme / layout-direction / Clean up / Save as PDF / Publish from your own controls with [`useWorkflowBuilderActions()`](https://www.workflowbuilder.io/docs/guides/configuring-the-editor/#custom-toolbar-without-the-editor-header).

## `<WorkflowBuilder.Root>` props

<!--
  Maintainer note: these props are documented on three surfaces. The type in
  packages/sdk/src/workflow-builder-root/workflow-builder-root.types.ts is the
  source of truth (the API reference is generated from its JSDoc). This table and
  apps/docs/src/content/docs/guides/configuring-the-editor.md mirror it by hand.
  When you add / rename / remove a prop, update all three. Descriptions may differ
  per surface; the set of prop names must match.
-->

| Prop                | Type                               | Description                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nodeTypes`         | `PaletteItemOrGroup[]`             | Node type definitions. Appear in the palette and drive validation. **Must be a stable reference** — declare at module scope or memoize.                                                                                                                                                                                                                                                             |
| `nodeTemplates`     | `WorkflowBuilderNodeTemplates`     | Per-node-type custom renderers. Map of `data.type` → React component, overriding the default node renderer for that type. **Stable reference required** (same as `nodeTypes`).                                                                                                                                                                                                                      |
| `edgeTemplates`     | `WorkflowBuilderEdgeTemplates`     | Per-edge-type custom renderers. Map of `edge.type` → React component taking ReactFlow `EdgeProps`, overriding the built-in `labelEdge`. Unregistered types fall back to the default edge. **Stable reference required** (same as `nodeTypes`).                                                                                                                                                      |
| `diagramTemplates`  | `TemplateModel[]`                  | Diagram templates available in the template selector. **Stable reference required** (same as `nodeTypes`).                                                                                                                                                                                                                                                                                          |
| `plugins`           | `WorkflowBuilderPlugin[]`          | Functions registering decorators. Synchronous, executed once.                                                                                                                                                                                                                                                                                                                                       |
| `jsonForm`          | `WorkflowBuilderJsonFormConfig`    | Custom JsonForms renderers, cells, translations.                                                                                                                                                                                                                                                                                                                                                    |
| `integration`       | `WorkflowBuilderIntegration`       | Data source / sink. Defaults to `localStorage`.                                                                                                                                                                                                                                                                                                                                                     |
| `onLoad`            | `(context) => void`                | Runs once after the initial load with a `WorkflowBuilderLoadContext` (`{ isEmpty, loadFailed, actions }`). The default opens the template selector for an empty diagram that loaded; a custom handler replaces it. After a failed `api` load (`loadFailed`), saving is refused for the rest of the mount.                                                                                           |
| `name`              | `string`                           | Workflow name shown in the header.                                                                                                                                                                                                                                                                                                                                                                  |
| `logo`              | `WorkflowBuilderLogo`              | Replaces the built-in editor header logo: an image URL, `{ light, dark }` per-theme URLs, or a custom element.                                                                                                                                                                                                                                                                                      |
| `logoHref`          | `string`                           | Wraps the editor header logo in a link opened in a new tab.                                                                                                                                                                                                                                                                                                                                         |
| `layoutDirection`   | `'DOWN' \| 'RIGHT'`                | Initial flow direction.                                                                                                                                                                                                                                                                                                                                                                             |
| `icons`             | `IconSet`                          | Icons that node types, templates and select options name, built with `defineIcons`. Only these are bundled; an unknown name renders a question mark and warns. Read when an icon renders: set it once, a later change does not refresh icons already on the canvas. See [Icons](#icons).                                                                                                            |
| `initialNodes`      | `WorkflowBuilderNode[]`            | Starting diagram nodes.                                                                                                                                                                                                                                                                                                                                                                             |
| `initialEdges`      | `WorkflowBuilderEdge[]`            | Starting diagram edges.                                                                                                                                                                                                                                                                                                                                                                             |
| `isValidConnection` | `WorkflowBuilderIsValidConnection` | Validate connections as the user draws them. See [Connection validation](#connection-validation). **Stable reference required.**                                                                                                                                                                                                                                                                    |
| `reactFlowProps`    | `WorkflowBuilderReactFlowProps`    | Advanced escape hatch for the underlying ReactFlow canvas. See [Advanced: ReactFlow props](#advanced-reactflow-props). Treat as static config (runtime value changes may not apply immediately).                                                                                                                                                                                                    |
| `theme`             | `'light' \| 'dark'`                | Controlled theme: the editor shows this value and never saves its own. Without `onThemeChange` the theme is pinned.                                                                                                                                                                                                                                                                                 |
| `onThemeChange`     | `(theme: Theme) => void`           | Called with the requested theme when the user toggles it while `theme` is controlled.                                                                                                                                                                                                                                                                                                               |
| `builtInControls`   | `BuiltInControls`                  | Hides built-in controls by key (`logo`, `folderName`, `workflowName`, `version`, `save`, `cleanUp`, `saveAsPdf`, `publish`, `readOnlyToggle`, `themeToggle`, `languageSelector`, `settings`, `workflowRename`, `export`, `import`, `templates`, `paletteToggle`, `delete`, `propertiesPanelToggle`); every key defaults to `true`. Hiding a control does not block its action or keyboard shortcut. |
| `edgeEndpoint`      | `'arrow' \| 'circle' \| 'none'`    | Terminator every edge ends with at its target, in the colour of the line: `'arrow'`, `'circle'` or `'none'` (default). Covers the edge drawn while connecting and custom edges drawn with `OptionalEdgePath` / `EdgePath`; an `endpoint` set on those wins.                                                                                                                                         |
| `children`          | `ReactNode`                        | Custom layout. Omit for the default floating-overlay layout (editor header, palette, canvas, properties panel). See [Compose a custom layout](#compose-a-custom-layout).                                                                                                                                                                                                                            |

Exact prop types come from the auto-generated [`WorkflowBuilderRootProps`](https://www.workflowbuilder.io/docs/api/core/workflowbuilderrootprops/) reference. For how and when to reach for each prop, see [Configuring the editor](https://www.workflowbuilder.io/docs/guides/configuring-the-editor/).

## Icons

Node types, templates and select options name their icon (`icon: 'Lightning'`). Register the icons your data names, one file per icon from any `@iconify-icons/*` set, and only those are bundled. The icon set is a separate package, so install the one you use:

```bash
npm install @iconify-icons/ph
```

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

The `Register` augmentation makes an unregistered name a type error. Own SVGs, icons fixed in code and icons registered by a plugin: see [Icons](https://www.workflowbuilder.io/docs/guides/configuring-the-editor/#icons).

## Persistence

Pick one of three strategies via the `integration` prop.

| Strategy       | Source / sink                                               | When to use                  |
| -------------- | ----------------------------------------------------------- | ---------------------------- |
| `localStorage` | Browser `localStorage`                                      | Prototyping, quick starts    |
| `api`          | `GET` / `POST` to user-provided endpoints                   | Backend-managed persistence  |
| `props`        | `onDataSave` callback + `initialNodes`/`initialEdges` props | Host-app-managed persistence |

```tsx
<WorkflowBuilder.Root
  integration={{
    strategy: 'api',
    endpoints: { load: '/api/load', save: '/api/save' },
  }}
/>
```

Every strategy saves automatically: after a change that comes more than 10 seconds after the last successful save or the initial load, when the tab closes, and when `<WorkflowBuilder.Root>` unmounts. Automatic saves write only unsaved changes and wait for the initial load. They run from `<WorkflowBuilder.Root>`, so a custom layout without the editor header saves too. `autoSave: false` turns all three off, while the Save button and `save()` from `useWorkflowBuilderActions()` still write:

```tsx
<WorkflowBuilder.Root integration={{ strategy: 'props', onDataSave, autoSave: false }} />
```

Full guide: [Persistence strategies on the docs site](https://www.workflowbuilder.io/docs/get-started/persistence/callback/).

## Plugins

The SDK exposes three extension points. Pass plugin functions to the `plugins` prop:

- **Component decorators** (`registerComponentDecorator`). Inject UI into named slots: `OptionalAppChildren`, `OptionalEdgeProperties`, `OptionalHooks` (invisible provider slot), `OptionalNodeContent` (receives `nodeId`), and on canvas nodes only `OptionalNodeOverlay`, `OptionalNodeCorner` (holds the validation `Status`; a `wrapper` decorator can replace it), `OptionalNodeHeaderEnd` and `OptionalNodeFooter`, all receiving `nodeId`; a custom node template renders these four itself. `OptionalEdgePath` wraps the path of every built-in edge and receives `EdgePathProps`; a `wrapper` decorator renders it with `runState` / `lineType` to show a run, and with `tone` next to `runState` to change the colour of that run state; a `modifyProps` decorator sets `endpoint` to override the Root's `edgeEndpoint` for one edge without dropping other wrappers, and a custom edge renders `OptionalEdgePath` to get the same states. The editor header, the palette and the properties panel have no slots; own UI there uses the `…Content` components (see [The built-in interface](#the-built-in-interface-state-actions-and-your-own-ui) below). A decorator on a slot that 4.0 removed logs a warning naming its replacement and renders nothing.
- **Function decorators** (`registerFunctionDecorator`). Run your code before or after SDK internals (e.g. `trackFutureChange`). The workflow menu's Export and Import items are not one of them: add items next to them with `WorkflowMenuItem` and hide `export` / `import` through `builtInControls`.
- **Translations** (`registerPluginTranslation`). Extend i18next keys with plugin-specific strings.

```tsx
import { WorkflowBuilder, type WorkflowBuilderPlugin, registerFunctionDecorator } from '@workflowbuilder/sdk';

const myPlugin: WorkflowBuilderPlugin = () => {
  registerFunctionDecorator('trackFutureChange', {
    place: 'after',
    callback: ({ params }) => auditLog(params),
    name: 'MyPlugin',
  });
};

export function App() {
  return <WorkflowBuilder.Root plugins={[myPlugin]} />;
}
```

Plugins are synchronous. If you need async work (config fetch, WASM load, feature flag lookup), await it outside the SDK and construct the plugin around the resolved value before passing it to `<Root>`.

Full guide: [Build a plugin](https://www.workflowbuilder.io/docs/guides/build-a-plugin/).

## The built-in interface: state, actions, and your own UI

Your own UI in the editor header, the palette and the properties panel does not go through `registerComponentDecorator`; it uses a separate, simpler model, with five tools that work the same way everywhere. (The `PropertiesPanel` slot still takes a props decorator, for the panel's `tabs`, labels and `onDeleteClick`.)

| You want to…                        | Use                                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| read state                          | [`useWorkflowBuilderState()`](https://www.workflowbuilder.io/docs/api/hooks/useworkflowbuilderstate/), e.g. `isReadOnly`, `isPaletteOpen`, `theme` |
| run a command from your own control | an action from `useWorkflowBuilderActions()`, e.g. `openTemplates()`                                                                               |
| hide a built-in control             | a key in `builtInControls` on `<WorkflowBuilder.Root>`                                                                                             |
| add your own UI                     | a component rendered under `<WorkflowBuilder.Root>`: `…Content`, `…MenuItem`                                                                       |
| supply what only your app can do    | an `EditorHeader…` supply component: Clean up, Save as PDF, version, Publish                                                                       |

A plugin has no JSX of its own, so it still reaches this model indirectly: it mounts one component through the `OptionalAppChildren` slot shown above, and that component uses these components inside it. Six `…Content` components cover the editor header, palette and properties-panel areas (`EditorHeaderToolsContent`, `EditorHeaderControlsContent`, `PaletteHeaderContent`, `PaletteFooterContent`, `PropertiesPanelHeaderContent`, `PropertiesPanelFooterContent`); two `…MenuItem` components add an item to a built-in menu (`WorkflowMenuItem`, `PropertiesPanelMenuItem`).

What only your app can do reaches the editor header the same way: `EditorHeaderCleanUp`, `EditorHeaderSaveAsPdf`, `EditorHeaderVersion` and `EditorHeaderPublish` render nothing, and while one is mounted its built-in control shows and its action (`cleanUp`, `saveAsPdf`, `publish`) runs what you passed. `useWorkflowBuilderState().availableActions` says which are supplied.

Each `…Content` component also takes an optional `place`, `'before'` (the default) or `'after'`, to stand before or after the area's whole built-in group instead of only before it, as a block that never lands between two built-in controls.

Hiding a control never removes what it does: the action and its keyboard shortcut (if any) stay available, so anywhere else that offers the same command keeps working.

`Button` in the example below comes from `@workflowbuilder/ui`, a separate package: `npm install @workflowbuilder/ui`.

```tsx
import {
  EditorHeaderToolsContent,
  PaletteFooterContent,
  WorkflowBuilder,
  useWorkflowBuilderActions,
  useWorkflowBuilderState,
} from '@workflowbuilder/sdk';
import { Button } from '@workflowbuilder/ui';

function App() {
  return (
    <WorkflowBuilder.Root builtInControls={{ templates: false }}>
      <WorkflowBuilder.DefaultLayout />
      <EditorHeaderToolsContent>
        <TemplatesButton />
      </EditorHeaderToolsContent>
      <PaletteFooterContent>
        <Button size="s" variant="ghost-secondary" onClick={openMarketplace}>
          Marketplace
        </Button>
      </PaletteFooterContent>
    </WorkflowBuilder.Root>
  );
}

function TemplatesButton() {
  const { isReadOnly } = useWorkflowBuilderState();
  const { openTemplates } = useWorkflowBuilderActions();
  return (
    <Button size="s" variant="ghost-secondary" disabled={isReadOnly} onClick={openTemplates}>
      Templates
    </Button>
  );
}
```

This hides the built-in Templates button in the palette footer, adds a replacement in the editor header, and puts a Marketplace button where Templates used to be.

Full guide, including the model's boundaries (mount order, read-only, duplicates): [Built-in interface: hide, move, add](https://www.workflowbuilder.io/docs/guides/build-a-plugin/#built-in-interface-hide-move-add).

## Connection validation

`isValidConnection` decides whether a dragged connection is allowed. Return `false` to reject it: no edge is created, no flicker. It receives the resolved `sourceNode` / `targetNode` (plus the raw `connection`), so you branch on node `data` without reaching into the store.

```tsx
import { WorkflowBuilder, type WorkflowBuilderIsValidConnection } from '@workflowbuilder/sdk';

// Module scope keeps the reference stable.
// A start node is the workflow entry point, so it can never be a connection target.
const isValidConnection: WorkflowBuilderIsValidConnection = ({ targetNode }) => !targetNode.data.isStartNode;

export function App() {
  return <WorkflowBuilder.Root isValidConnection={isValidConnection} />;
}
```

Validates interactive drags only, not programmatic edge writes (templates, paste, `setStoreEdges`). Fail-open: if an endpoint can't be resolved to a node, the connection is allowed.

## Advanced: ReactFlow props

`reactFlowProps` forwards extra props to the underlying ReactFlow canvas for things the SDK doesn't expose directly (zoom limits, key codes, `onNodeClick`, performance flags, …).

```tsx
const reactFlowProps = {
  maxZoom: 1.5,
  zoomOnDoubleClick: false,
  onNodeClick: (_, node) => console.log(node.id),
} satisfies WorkflowBuilderReactFlowProps;

<WorkflowBuilder.Root reactFlowProps={reactFlowProps} />;
```

Props the SDK owns (graph data, the connection / selection / change handlers, type maps, `colorMode`, …) can't be set here. To observe SDK events use the listener APIs (`addNodeChangedListener`, …); to theme use [Theming](#theming). Treat `reactFlowProps` as static config: runtime value changes may not apply immediately.

## Theming

The editor exposes a small set of CSS custom properties for top-level styling. Override them on `.workflow-builder-root`. The class sits on the editor's element and on the container its popups render in, so one block reaches the whole editor:

```css
.workflow-builder-root {
  --wb-public-background-color: #fafafa;
  --wb-public-transition: 0.15s ease-in;
  --wb-public-font-family: 'Inter', system-ui, sans-serif;
  --wb-public-font-family-mono: 'JetBrains Mono', ui-monospace, monospace;
}
```

Available tokens: `--wb-public-background-color`, `--wb-public-canvas-grid-color` (the canvas dot grid; `transparent` hides it), `--wb-public-transition`, `--wb-public-font-family`, `--wb-public-font-family-mono`, plus scrollbar styling (`--wb-public-scroll-width`, `--wb-public-scroll-radius`, `--wb-public-scroll-thumb-color`, `--wb-public-scroll-track-color`), the snackbar stack's position (`--wb-public-snackbar-offset-bottom`, a CSS length from the viewport bottom to the lowest snackbar, default `20px`), the default layout's outer spacing (`--wb-public-layout-spacing`, the gap between the canvas edge, the header and the side panels, a CSS length with a unit, default `0.75rem`) and the edge hit area (`--wb-public-edge-hit-width`, a unitless width in flow units, default `12`; `20` restores the hit area before 4.0). `--wb-public-font-family` controls the builder root and the Poppins-backed type roles; the proportional `wb-text-code` role remains Inter. `--wb-public-font-family-mono` controls `wb-text-code-mono` and the syntax editor.

The editor also writes one variable you read and never set: `--wb-public-editor-header-bottom` on the Root element, the distance in pixels from the Root's top to the header's bottom edge, so an overlay you place under the header follows it when it wraps. It is `0px` without the header or while the header is hidden.

Overrides on `:root` are ignored, except for primitive design tokens such as `--wb-ds-colors-*` and `--wb-ds-space-*`. Keep those on `:root`: the canvas geometry tokens read the spacing, size and radius primitives there, so a primitive set on `.workflow-builder-root` does not reach node and edge geometry. Custom layouts passed as Root children and the editor's own popups inherit the overrides; content that a host or plugin portals elsewhere does not, because CSS variables follow DOM ancestry, not the React tree.

To theme the editor from your own variables, keep them on `:root` and bridge them on the editor's element. They flow in by inheritance and follow your theme switches:

```css
:root {
  --acme-font: 'Inter', sans-serif;
}

.workflow-builder-root {
  --wb-public-font-family: var(--acme-font);
}
```

Deeper color and spacing customization goes through the generated `--wb-ds-*` design-token layer from `@workflowbuilder/ui`. Hand-authored overrides use `--wb-public-*`. The UI Library's component pages include generated CSS-variable tables for component-local UI overrides. Full guide: [Design system and customization](https://www.workflowbuilder.io/docs/overview/features/design-system-and-customization/).

**Prefix ownership.** The Workflow Builder namespace has three families. `--wb-ds-*` variables come from the Figma design-token export, `--wb-sdk-*` variables are private SDK implementation details, and `--wb-public-*` variables are the supported customization contract shared by `@workflowbuilder/ui` and `@workflowbuilder/sdk`. `--wb-ds-*` names are not part of that contract: they are generated from the design tokens and can change in a minor release. Every `var(--…)` in workspace CSS is validated in continuous integration (CI) against the set of names that actually exist.

## CSS boundary

`@workflowbuilder/sdk/style.css` styles only the editor. It applies no styles to `<html>` or
`<body>`: only the `--wb-ds-*` token variables are declared on `:root`, and every rule is
scoped to `.workflow-builder-root`.

**Give the editor a sized parent.** The editor fills its container, so the container needs a
height or the editor renders 0px tall. A full-window host adds:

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

For an editor inside a panel, size the panel instead. In a custom layout, size the element
around `<WorkflowBuilder.Canvas />`.

**Theme and state attributes.** The editor sets `data-wb-theme="light"` or `"dark"` on its
element and on the popup container, so dark-mode styles for custom nodes use
`[data-wb-theme='dark'] …`. While the variable picker is open, the element also carries
`data-wb-overlay="variable-picker"` for hosts that want to dim more than the editor.

**What still reaches the editor.** Editor rules carry the weight of one id selector, so plain
host rules and resets (Bootstrap's reboot, Tailwind's preflight, `button { all: unset }`) do
not restyle it. These still do:

- host rules with an id or `!important` that match inside the editor. Bootstrap's utility classes
  are `!important`, so on a Bootstrap page the variable text field takes Bootstrap's border colour
  and its suggestions list loses its padding;
- host rules with a class, such as `.app button { … }`, on the bundled third-party internals (React
  Flow's canvas, react-day-picker's calendar), which keep their own selectors' weight. This includes
  layout: `.app div { position: static }` misplaces the canvas's nodes, ports and edges. Keep such
  rules out of the editor without adding weight: `.app div:not(:where(.workflow-builder-root *))`;
- the root font size: sizes are in `rem` and assume the browser default of 16px;
- `box-sizing` in SDK panels, custom nodes and plugin content: the editor's `border-box` default
  there has zero weight, so any host rule wins. The UI library's own components declare it at full
  weight;
- properties the editor leaves unset: a host `p { line-height: 2 }` still applies to editor text
  that sets no line height, because the editor's rules win only for what they declare.

To override an editor element on purpose, use your own id plus the class written twice, for
example `#app .workflow-builder-root.workflow-builder-root .my-node-title { … }`. It beats the SDK's
single-class rules and every UI rule with up to two class-level selectors (classes, attributes,
states such as `:hover`), in any order. Against an SDK rule with more class-level selectors than the
part of your selector after the root classes, add the root class once more for each extra one, or
use `!important`.

**Load order and versions.** Stylesheet order never decides between an SDK component rule and a UI
rule. The SDK rule wins unless the UI rule has two or more class-level selectors more than it, and
that UI rule then wins in any order too. SDK 4.x bundles one `@workflowbuilder/ui` 2.x release. When
your own copy is a different version, what both copies declare under the same selector (token and
variable defaults, the `wb-text-*` typography classes) follows whichever copy loads later.

Upgrading from 3.x: see [Upgrade to 4.0](https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/).

## Single-instance constraint

Mount one `<WorkflowBuilder.Root>` per page. Plugin / JsonForms / i18n registries and the `useStore.{getState,setState,subscribe}` facade all share a module-level singleton, so two Roots on the same page would silently clash. If you need multiple "workflows" on one page, render them sequentially (mount → save → unmount → mount next).

## TypeScript

`dist/index.d.ts` ships the SDK's types: icon names (`WBIcon`), domain types (`WorkflowBuilderNode`, `WorkflowBuilderEdge`, `NodeData`, `DiagramModel`, `PaletteItemOrGroup`, `TemplateModel`, …), plugin contracts, and integration types. No extra `@types/*` package needed. The file has two imports that do not resolve from the package; TypeScript reports them only with `skipLibCheck: false`, so keep `skipLibCheck: true`.

Full API reference: <https://www.workflowbuilder.io/docs/api/core/workflowbuilder/>.

## Browser and runtime

- **Client-side only.** The SDK holds module-level singletons (zustand store identity, i18next instance, immer's frozen-object cache) and uses `i18next-browser-languagedetector`. Mount inside `'use client'` boundaries on Next.js, or behind a client-only wrapper (`dynamic(() => import('./Editor'), { ssr: false })`) on other SSR frameworks.
- **Modern browsers.** Last two versions of Chrome, Firefox, Safari, Edge.
- **React 18 or 19.**

## Peer dependencies

Only the libraries your app touches directly are peers. Install them alongside the SDK
(ranges declared in `peerDependencies`):

- `react`, `react-dom` (`^18.0.0 || ^19.0.0`) — already in any React app
- `@xyflow/react` (`^12.0.0`) — `Node`, `Edge`, `EdgeProps`, `NodeChange` types you use
- `zustand` (`^5.0.0`) — `useStore` / `useChangesTrackerStore` return zustand store types

They stay peers so the consumer app and the SDK share a single copy of each — required
for singletons (zustand store identity, xyflow's React context). The remaining libraries
the SDK relies on — `@jsonforms/core`, `@jsonforms/react`, `i18next`, `react-i18next`,
`i18next-browser-languagedetector`, `immer` — are regular `dependencies`: they install
automatically and are still externalized from the build, so package managers dedupe them
to a single copy via the caret ranges (they hold singletons too — the i18next instance,
immer's frozen-object cache, the JsonForms contexts — which is why they are never
bundled).

Writing custom JsonForms renderers, cells, or testers still needs only the SDK: the
authoring primitives (`withJsonFormsControlProps`, `rankWith`, `uiTypeIs`, `useJsonForms`,
`ControlProps`, …) are re-exported from `@workflowbuilder/sdk`. Import them from there,
never from `@jsonforms/*` directly — that guarantees your renderer uses the SDK's single
JsonForms copy instead of a second one that would break the React context.

## Support

Built and maintained by [Synergy Codes](https://synergycodes.com/) - the engineers behind the SDK shipping workflow tools for 15 years across 20+ industries. Available for integration, customization, UX, back-end logic, and end-to-end delivery.

[Talk to the team →](https://workflowbuilder.io/consulting/)

## License

Apache 2.0 — see [LICENSE](./LICENSE).
