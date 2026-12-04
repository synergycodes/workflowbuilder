---
title: Side effects & limitations
description: What the SDK does to global state on import, and the runtime limits to design around.
sidebar:
  order: 6
---

Importing and mounting `@workflowbuilder/sdk` changes some global state, listed below alongside the runtime limitations it ties into — knowing both up front saves debugging time later.

## Side effects on import

- **`i18next`** — initialises the i18next instance with `react-i18next`, the language detector, and the SDK's bundled `en` / `pl` translations. If your app already configured i18next before importing the SDK, the SDK's `i18n.init(...)` is a no-op for the second `init` per i18next's contract — the registry is shared.
- **`globalThis`** — the bundled `@workflowbuilder/ui` keeps its popup container context under `Symbol.for('@workflowbuilder/ui/portal-container@2')`, so the SDK's copy of the library and your app's copy share one context.
- **`localStorage`** — the language detector stores the detected language under `i18nextLng`.

## Side effects while the editor runs

- **`<body>`** — `<WorkflowBuilder.Root>` appends one popup container (a `display: contents` element with the editor's class and theme), auto-growing text areas measure with one hidden `<textarea>`, and Base UI locks the page scroll while a modal is open. The SDK writes nothing else to `<html>` or `<body>`; see [Style boundary between the editor and the host page](/get-started/upgrade-to-4/#style-boundary-between-the-editor-and-the-host-page).
- **`localStorage`** — a theme change made in the editor while the `theme` prop is not set is stored under `wb-theme`.
- **Ace** — once the code editor in the Import or Export window first loads, it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors unless they set `useWorker: true`.

## Known limitations

### Single instance per page

Mount only one `<WorkflowBuilder.Root>` per page. Multi-instance is not supported: the plugin / decorator / JsonForms / i18n registries are module-level singletons shared across mounts, so two Roots on the same page would silently fight over those resources. The imperative `useStore.{getState,setState,subscribe}` facade also resolves through a module-level "current" pointer, so writes from one subtree would leak into another. If you need to swap workflows on the same page, render them sequentially (mount → save → unmount → mount next).

### Raw-TS subpath exports

`@workflowbuilder/sdk/<subpath>` ships raw `.ts` files and reaches into SDK internals that may change without notice. External consumers should import only from the root (`@workflowbuilder/sdk`), which goes through the curated barrel. Subpath imports are for monorepo use only.

### React deduplication (local-path installs only)

When installed via `npm install <local-path>`, the consumer's bundler may resolve `react` from the library's `node_modules` instead of the consumer's. Fix with `resolve.dedupe: ['react', 'react-dom', '@xyflow/react']`. Not needed when installing the SDK from npm.
