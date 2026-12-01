/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { type Plugin, type Rollup, defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import svgr from 'vite-plugin-svgr';

import { editorPostcssPlugins } from '../ui/postcss-pipeline.mjs';
import { copyUiFontAssets } from './font-assets.mjs';

// Packages that must NOT be bundled into the SDK build. Two reasons:
// 1. Singleton hazards — i18next translation registry, zustand store
//    identity, JsonForms
//    React contexts, and React itself all break when two copies of the
//    library exist in the consumer's runtime. Externalizing forces the
//    build to reference a single installed copy.
// 2. Bundle bloat — these libs together account for ~500-800 KB that
//    most consumer apps already ship. Sharing the consumer's copy keeps
//    the editor lean.
//
// This list is INTENTIONALLY broader than `peerDependencies`. Only the
// libraries a consumer touches directly (react, react-dom, @xyflow/react,
// zustand) are peers; the rest (the JsonForms packages, immer, the
// i18next family, @base-ui/react) are regular
// `dependencies` so consumers don't have to install them by hand. Keeping
// the latter externalized (not bundled) still lets package managers dedupe
// them to a single copy via the caret ranges — bundling would instead
// hard-code a second copy and reintroduce the singleton hazards above. So:
// externalize all of them, but only declare the consumer-facing ones as
// peers.
// @base-ui/react is here even though the SDK does not import it directly:
// it is pulled in transitively through the bundled @workflowbuilder/ui and would
// otherwise get inlined a second time alongside the copy @workflowbuilder/ui
// (or the consumer app) already ships.
// Anything not on this list (clsx, notistack, remeda, ace-builds,
// react-ace, react-mentions-ts, ajv, …) is small enough or
// SDK-internal enough that bundling is fine.
const EXTERNAL_PACKAGES = [
  'react',
  'react-dom',
  '@xyflow/react',
  '@jsonforms/core',
  '@jsonforms/react',
  'i18next',
  'i18next-browser-languagedetector',
  'react-i18next',
  'immer',
  'zustand',
  '@base-ui/react',
];

const isExternalPackage = (id: string) =>
  EXTERNAL_PACKAGES.some((packageName) => id === packageName || id.startsWith(`${packageName}/`));

const distributionDirectory = path.resolve(import.meta.dirname, 'dist');
const STYLESHEET = 'style.css';
const ENTRY = 'index.js';

// The font faces are merged before the write, so the stylesheet reaches disk once, in its final form.
function emitUiFontAssets(): Plugin {
  const uiDistribution = path.resolve(import.meta.dirname, '../ui/dist');

  return {
    name: 'wb-sdk:emit-ui-font-assets',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const fontStylesPath = path.resolve(uiDistribution, 'fonts.css');
        if (!fs.existsSync(fontStylesPath)) {
          throw new Error('@workflowbuilder/ui dist is missing fonts.css - build the UI first: `pnpm build:ui`');
        }
        const stylesheet = bundle[STYLESHEET];
        if (stylesheet?.type !== 'asset') {
          throw new Error(
            `wb-sdk:emit-ui-font-assets: the Vite build emitted no ${STYLESHEET} to receive the font faces`,
          );
        }

        const layerOrder = fs
          .readFileSync(path.resolve(import.meta.dirname, '../ui/src/styles/layers.css'), 'utf8')
          .trim();
        const fontStyles = fs.readFileSync(fontStylesPath, 'utf8').replace(layerOrder, '').trimStart();
        const withoutUiFontFaces = String(stylesheet.source).replaceAll(
          /@font-face\s*{(?=[^{}]*font-family:\s*["']?(?:Poppins|Inter)["']?\s*;)[^{}]*}/g,
          '',
        );
        stylesheet.source = `${withoutUiFontFaces}\n${fontStyles}`;
      },
    },
    writeBundle() {
      copyUiFontAssets(path.resolve(uiDistribution, 'assets'), path.resolve(distributionDirectory, 'assets'));
    },
  };
}

function outputContent(output: Rollup.OutputChunk | Rollup.OutputAsset): string | Uint8Array {
  return output.type === 'chunk' ? output.code : output.source;
}

const SOURCE_MAP_COMMENT = /\/\/# sourceMappingURL=\S+\n?$/;

// Only watch builds append the source map comment: compared with it, the first one after an install would rewrite
// every chunk and reload the app for nothing.
function isOnDisk(filePath: string, content: string | Uint8Array): boolean {
  if (!fs.existsSync(filePath)) return false;
  if (typeof content !== 'string') return fs.readFileSync(filePath).equals(content);
  return fs.readFileSync(filePath, 'utf8').replace(SOURCE_MAP_COMMENT, '') === content.replace(SOURCE_MAP_COMMENT, '');
}

const watcherLock = path.resolve(import.meta.dirname, 'node_modules/.sdk-watcher.pid');

function watcherLockOwner(): number | undefined {
  return fs.existsSync(watcherLock) ? Number(fs.readFileSync(watcherLock, 'utf8')) : undefined;
}

function isRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// Two watchers on one `dist` break each other's declaration build, so a later one leaves the job to the first.
function claimWatcherLock() {
  const owner = watcherLockOwner();
  if (owner !== undefined && owner !== process.pid && isRunning(owner)) {
    console.log(`sdk watcher already running (pid ${owner}); this one exits and the apps keep using its dist`);
    // eslint-disable-next-line unicorn/no-process-exit -- code 0, so the dev command that started it keeps its app
    process.exit(0);
  }

  fs.writeFileSync(watcherLock, String(process.pid));
  process.on('exit', () => {
    if (watcherLockOwner() === process.pid) fs.rmSync(watcherLock);
  });
  // A signal's default action skips the 'exit' handlers.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => process.exit());
  }
}

// The app keeps the last good `dist` and shows no error overlay, so this line is the only signal of a failure.
function reportFailedRebuild() {
  console.error('sdk dist failed');
}

/**
 * `vite build --watch` only. An app dev server reads `dist` while this rebuilds, so `dist` is never emptied,
 * unchanged files are not rewritten (each write is a reload in the app), and the entry and stylesheet the app
 * imports are written last, each in one rename, once the chunks they point at are on disk. Hashed chunks a rebuild
 * leaves behind are removed one build later, since an app that has not reloaded yet may still fetch them.
 */
function watchOutput(): Plugin {
  const deferredWrites = new Map<string, string | Uint8Array>();
  let currentFiles = new Set<string>();
  let previousFiles = new Set<string>();
  let olderFiles = new Set<string>();
  let isWritten = false;

  function removeFilesNoRecentBuildEmitted() {
    for (const fileName of olderFiles) {
      if (previousFiles.has(fileName) || currentFiles.has(fileName)) continue;
      fs.rmSync(path.resolve(distributionDirectory, fileName), { force: true });
    }
    olderFiles = previousFiles;
    previousFiles = currentFiles;
  }

  return {
    name: 'wb-sdk:watch-output',
    apply: (config, { command }) => command === 'build' && Boolean(config.build?.watch),
    config() {
      claimWatcherLock();
      return {
        logLevel: 'warn',
        build: { emptyOutDir: false, sourcemap: true, reportCompressedSize: false },
      };
    },
    buildStart() {
      isWritten = false;
    },
    buildEnd(error) {
      if (error) reportFailedRebuild();
    },
    renderError: reportFailedRebuild,
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        deferredWrites.clear();
        currentFiles = new Set(Object.keys(bundle));
        for (const [fileName, output] of Object.entries(bundle)) {
          const content = outputContent(output);
          if (isOnDisk(path.resolve(distributionDirectory, fileName), content)) {
            delete bundle[fileName];
          }
        }
        for (const fileName of [STYLESHEET, ENTRY]) {
          const output = bundle[fileName];
          if (output === undefined) continue;
          deferredWrites.set(fileName, outputContent(output));
          delete bundle[fileName];
        }
      },
    },
    writeBundle: {
      order: 'pre',
      handler() {
        for (const [fileName, content] of deferredWrites) {
          const target = path.resolve(distributionDirectory, fileName);
          fs.writeFileSync(`${target}.tmp`, content);
          fs.renameSync(`${target}.tmp`, target);
        }
        removeFilesNoRecentBuildEmitted();
        isWritten = true;
      },
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (!isWritten) return;
        console.log(`sdk dist ready (${new Date().toLocaleTimeString()})`);
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    svgr(),
    react(),
    emitUiFontAssets(),
    dts({
      // Bundle all type declarations into a single dist/index.d.ts file
      // via rollup-plugin-dts (matches the meeting decision to stop
      // maintaining a hand-written index.d.ts shim).
      rollupTypes: true,
      tsconfigPath: './tsconfig.json',
      include: ['src/**/*'],
      exclude: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
      // Inline types from workspace-internal packages so external consumers
      // don't need to install them. Both packages are bundled into the SDK's
      // runtime (not externalized in Vite's build), so their types must be
      // inlined too - otherwise dist/index.d.ts would reference packages the
      // SDK does not declare as dependencies.
      bundledPackages: ['@workflowbuilder/ui', '@workflow-builder/types'],
      // The one type we can't reach from source alone — the ai-tools-control
      // depends on a few @jsonforms types we export for consumer convenience.
      insertTypesEntry: true,
      // The plugin only logs declaration errors, and a type it cannot emit then ships as an import of a missing file.
      afterDiagnostic(diagnostics) {
        if (diagnostics.length > 0) {
          throw new Error(`Type declarations failed with ${diagnostics.length} error(s); see the log above.`);
        }
      },
    }),
    // Last, so it sees the stylesheet with the font faces merged in.
    watchOutput(),
  ],
  resolve: {
    alias: {
      '@/assets': path.resolve(import.meta.dirname, 'src/assets'),
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  css: {
    postcss: {
      plugins: editorPostcssPlugins('sdk'),
    },
  },
  // Inline `process.env.NODE_ENV` at SDK build time. The SDK bundles deps
  // (immer, react/jsx-runtime, etc.) that still ship `process.env.NODE_ENV`
  // gates; without this, the published dist references `process` at runtime
  // and explodes in non-Node hosts (raw ESM, Workers, edge runtimes) with
  // `ReferenceError: process is not defined`. Hard-coding `'production'`
  // strips dev-only branches from those deps — correct default for a
  // distributable library.
  // Scoped to `build` only — Vitest runs with `command === 'serve'` and
  // depends on dev-mode React (`React.act`) + immer dev checks for tests.
  ...(command === 'build' && {
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
  }),
  build: {
    lib: {
      entry: path.resolve(import.meta.dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: 'index',
      cssFileName: 'style',
    },
    rollupOptions: {
      external: isExternalPackage,
    },
    outDir: distributionDirectory,
    emptyOutDir: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
  },
}));
