### Title: The in-repo apps run the SDK's built `dist`

### Proposed by: Jan Librowski

### Date: 18.11.2026

## Context

`apps/demo` and `apps/ai-studio` aliased `@workflowbuilder/sdk` to `packages/sdk/src`, while `@workflowbuilder/ui` and
`@workflowbuilder/temporal` were already consumed through their `dist`. Nothing in the repo ran the artifact npm
consumers install, and two bugs went unseen by it:

- The SDK's PostCSS plugins (`packages/ui/postcss-pipeline.mts`) ran only in the SDK build, so the apps compiled SDK CSS without
  them: transparent side panels and weak SDK rules, the deployed AI Studio included. The fix then was to repeat the
  plugins in both apps' Vite configs.
- The SDK bundles its own copy of `@workflowbuilder/ui`. A consumer who also installs the UI library gets two copies of
  the popup-container context, and UI popups inside the editor render unstyled in `<body>`. The fix (a `Symbol.for`
  key on `globalThis` in `packages/ui/src/shared/portal-container/portal-container.tsx`) had no guard.

## Decision

1. **The apps import the SDK through its package `exports`** in dev, test and build, and get types from
   `dist/index.d.ts`. The source aliases, the `paths` entries and the copied PostCSS step are gone. The SDK builds on
   install through `prepare`, like `ui` and `temporal`; `prepublishOnly` went, since `pnpm publish` runs `prepare`.
2. **`pnpm dev:demo` and `pnpm dev:ai-studio` start the SDK watcher** (`pnpm dev:sdk`, `vite build --watch`). Watch
   mode alone (`watchOutput` in `vite.config.mts`) keeps `dist` whole for the app dev server reading it: no emptying,
   unchanged files not rewritten, and `index.js` and `style.css` written last by rename, once the chunks they point at
   are on disk. Hashed chunks a rebuild leaves behind are removed one build later, since an app that has not reloaded
   yet may still fetch them. It adds sourcemaps and prints `sdk dist ready` after each rebuild, or `sdk dist failed`
   when one fails. One watcher owns `dist`, because two declaration builds in one `dist` delete each other's files: a
   second one (both dev commands running at once) prints `sdk watcher already running` and waits, and when the first
   ends, however it ends, prints `sdk watcher taking over` and builds. The lock is a named pipe (a socket file on
   Linux and macOS, `watcher-lock.mts`), not a pid file: the OS closes it with the process, so a killed owner leaves
   no stale lock, and a waiting watcher learns at once that the owner is gone, with no polling. Exiting instead of
   waiting left the second app on a `dist` nobody rebuilt once the first command stopped. Rollup watches source files only once a watcher's first build ends, so a save during that build starts no rebuild; the watcher then prints `sdk dist stale` with the file, instead of re-saving it, which would depend on timing. Every build now merges the font faces into
   `style.css` before writing it, so the file reaches disk once. `pnpm build:lib` output is byte-identical to the
   output before this change.
3. **The app dev server reloads the page when SDK JavaScript changes** (`serve-sdk.mts`). Each rebuild is a new module
   graph with its own stores and registries, and Fast Refresh would run it next to the old one.
4. **`WB_SDK_SOURCE=1` serves the SDK from source in the dev server only**, with HMR and the SDK's PostCSS plugins, as
   a best-effort mode for visual work. `vite build` ignores it, so no image or CI build can ship an app built from
   source.
5. **AI Studio's tests that render SDK internals run against source** in a second Vitest project, and are named
   `*.sdk-source.test.*`; every other test runs against `dist`. Such a test imports a component from
   `packages/sdk/src`, which reads the source store, while its `useStore` from the public entry would read the one in
   `dist`. Its types need the same treatment (`apps/ai-studio/tsconfig.sdk-source.json`), because an app's
   `declare module '@workflowbuilder/sdk'` narrows the public entry only. A test on `dist` that imports SDK source
   fails instead of running two copies of the SDK.
6. **`pnpm e2e:packages` checks the published shape in a browser**: it packs the SDK and the UI library, installs both
   as separate packages into a consumer app outside the repo, and asserts the popup container and the SDK CSS from
   computed styles. CI runs it on every PR.

## Consequences

- An SDK change reaches the running app in about 4-5 s instead of at once; declarations follow a few seconds later.
- Both bugs above now fail before merge: removing the PostCSS plugins fails `pnpm build:lib` (the built-CSS checker)
  and the browser check, and a plain `createContext` in the portal container fails the browser check. In the dev flow
  the demo shows the transparent panels, and AI Studio's Response format popup lands unstyled in `<body>`.
- A failed SDK rebuild shows no error overlay in the app: the page stays on the last good build, and the failure is
  in the watcher's output only.
- App typecheck, tests and builds read whatever `dist` is on disk, so without the watcher they need `pnpm build:lib`
  after an SDK edit.
- `pnpm install` takes about 10 s longer, the time of one SDK build.
- A full `pnpm build:lib` while an app runs empties `dist`; the page reloads into errors and again once the build is
  back.
