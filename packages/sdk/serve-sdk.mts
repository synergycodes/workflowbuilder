import path from 'node:path';
import { type Alias, type Plugin, normalizePath } from 'vite';

import { editorPostcssPlugins } from '../ui/postcss-pipeline.mjs';

const sourceDirectory = path.resolve(import.meta.dirname, 'src');
const distributionDirectory = `${normalizePath(path.resolve(import.meta.dirname, 'dist'))}/`;

function isSdkSourceMode(): boolean {
  return process.env['WB_SDK_SOURCE'] === '1';
}

/** Resolves `@workflowbuilder/sdk` and its stylesheet to the SDK source instead of the built `dist`. */
export function sdkSourceAlias(): Alias[] {
  return [
    { find: /^@workflowbuilder\/sdk\/style\.css$/, replacement: path.join(sourceDirectory, 'index.css') },
    { find: /^@workflowbuilder\/sdk$/, replacement: path.join(sourceDirectory, 'index.ts') },
    // SDK source imports its own files through `@/`; the apps do not use that prefix.
    { find: '@/assets', replacement: path.join(sourceDirectory, 'assets') },
    { find: '@', replacement: sourceDirectory },
  ];
}

/**
 * How an in-repo app's dev server takes the SDK. By default it runs the built `dist` that `pnpm dev:sdk`
 * keeps up to date, and reloads the page when its JavaScript changes. With `WB_SDK_SOURCE=1` it serves the
 * SDK source with HMR instead: best effort, not the build that ships. `vite build` is never affected.
 */
export function serveSdk(): Plugin {
  let pendingReload: ReturnType<typeof setTimeout> | undefined;

  return {
    name: 'wb-sdk:serve-sdk',
    apply: 'serve',
    // Vitest and `vite preview` resolve their config as `serve` too.
    config(_config, { mode, isPreview }) {
      if (!isSdkSourceMode() || isPreview || mode === 'test') return;
      console.warn('[sdk] WB_SDK_SOURCE=1: serving the SDK from source. This is not the build that ships.');
      return {
        resolve: { alias: sdkSourceAlias() },
        css: { postcss: { plugins: editorPostcssPlugins('sdk') } },
      };
    },
    configureServer(server) {
      // The whole directory, so a full build that empties `dist` and fills it again is seen to the end.
      if (!isSdkSourceMode()) server.watcher.add(distributionDirectory);
    },
    // A rebuilt SDK is a new module graph with its own stores and registries; hot-swapping it under the
    // app would leave two of them running side by side. One reload per burst of writes.
    hotUpdate({ file }) {
      if (isSdkSourceMode() || !file.startsWith(distributionDirectory) || !file.endsWith('.js')) return;
      if (this.environment.name !== 'client') return [];
      const { hot } = this.environment;
      clearTimeout(pendingReload);
      pendingReload = setTimeout(() => hot.send({ type: 'full-reload' }), 200);
      return [];
    },
  };
}
