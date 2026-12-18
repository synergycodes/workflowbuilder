---
title: Side effects & limitations
description: What the SDK does to global state on import, and the runtime limits to design around.
sidebar:
  order: 6
---

Importing and mounting `@workflowbuilder/sdk` changes some global state, listed below alongside the runtime limitations it ties into — knowing both up front saves debugging time later.

## Side effects on import

- **`i18next`** - initialises the default i18next instance with `react-i18next`, the language detector, and the SDK's bundled `en` / `pl` translations. When your app resolves the same `i18next` copy, the instance is shared, and a second `i18n.init(...)` replaces its resources: whichever side calls `init` last keeps its translations and the other loses them. Do not call `init` again; import the SDK first and add your own strings to the instance it set up:

  ```ts
  import '@workflowbuilder/sdk';
  import i18n from 'i18next';

  i18n.addResourceBundle('en', 'myApp', { greeting: 'Hello' });
  i18n.addResourceBundle('pl', 'myApp', { greeting: 'Cześć' });
  ```

- **`globalThis`** — the bundled `@workflowbuilder/ui` keeps its popup container context under `Symbol.for('@workflowbuilder/ui/portal-container@2')`, so the SDK's copy of the library and your app's copy share one context.
- **`localStorage`** — the language detector stores the detected language under `i18nextLng`.

## Side effects while the editor runs

- **`<body>`** — `<WorkflowBuilder.Root>` appends one popup container (a `display: contents` element with the editor's class and theme), auto-growing text areas measure with one hidden `<textarea>`, and Base UI locks the page scroll while a modal is open. The SDK writes nothing else to `<html>` or `<body>`; see [Style boundary between the editor and the host page](/get-started/upgrade-to-4/#style-boundary-between-the-editor-and-the-host-page).
- **`localStorage`** — a theme change made in the editor while the `theme` prop is not set is stored under `wb-theme`.
- **Ace** — once the code editor in the Import or Export window first loads, it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors unless they set `useWorker: true`.

## Known limitations

### Single instance per page

Mount only one `<WorkflowBuilder.Root>` per page. Multi-instance is not supported: the plugin / decorator / JsonForms / i18n registries are module-level singletons shared across mounts, so two Roots on the same page would silently fight over those resources. The store behind `useStore` is one module-level singleton too, so both Roots would read and write the same diagram state. If you need to swap workflows on the same page, render them sequentially (mount → save → unmount → mount next).

### Root import only

The package exports only its root (`@workflowbuilder/sdk`) and `@workflowbuilder/sdk/style.css`. Every other subpath fails to resolve, in the monorepo as well, so import from the root.

### React deduplication (local-path installs only)

When installed via `npm install <local-path>`, the consumer's bundler may resolve `react` from the library's `node_modules` instead of the consumer's. Fix with `resolve.dedupe: ['react', 'react-dom', '@xyflow/react']`. Not needed when installing the SDK from npm.
