/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { type Plugin, defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import svgr from 'vite-plugin-svgr';

import { editorPostcssPlugins } from '../ui/postcss-pipeline.mjs';
import { copyUiFontAssets } from './font-assets.mjs';

// Packages that must NOT be bundled into the SDK build. Three reasons:
// 1. Singleton hazards — i18next translation registry, zustand store
//    identity, JsonForms
//    React contexts, and React itself all break when two copies of the
//    library exist in the consumer's runtime. Externalizing forces the
//    build to reference a single installed copy.
// 2. Bundle bloat — these libs together account for ~500-800 KB that
//    most consumer apps already ship. Sharing the consumer's copy keeps
//    the editor lean.
// 3. Security fixes — dompurify stays external so the version the
//    consumer installs and audits is the one that runs.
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
  'dompurify',
];

const isExternalPackage = (id: string) =>
  EXTERNAL_PACKAGES.some((packageName) => id === packageName || id.startsWith(`${packageName}/`));

function emitUiFontAssets(): Plugin {
  const distributionDirectory = path.resolve(import.meta.dirname, 'dist');
  let buildFailed = false;

  return {
    name: 'wb-sdk:emit-ui-font-assets',
    apply: 'build',
    buildStart() {
      buildFailed = false;
    },
    buildEnd(error) {
      buildFailed = error !== undefined;
    },
    closeBundle() {
      if (buildFailed) return;

      const uiDistribution = path.resolve(import.meta.dirname, '../ui/dist');
      const stylesheetPath = path.resolve(distributionDirectory, 'style.css');
      const fontStylesPath = path.resolve(uiDistribution, 'fonts.css');
      const assetsDirectory = path.resolve(distributionDirectory, 'assets');

      if (!fs.existsSync(fontStylesPath)) {
        throw new Error('@workflowbuilder/ui dist is missing fonts.css - build the UI first: `pnpm build:ui`');
      }
      if (!fs.existsSync(stylesheetPath)) {
        throw new Error(
          `wb-sdk:emit-ui-font-assets: ${stylesheetPath} is missing - ` +
            'the Vite build emitted no SDK stylesheet to receive the font faces',
        );
      }

      const layerOrder = fs
        .readFileSync(path.resolve(import.meta.dirname, '../ui/src/styles/layers.css'), 'utf8')
        .trim();
      const fontStyles = fs.readFileSync(fontStylesPath, 'utf8').replace(layerOrder, '').trimStart();
      const stylesheet = fs
        .readFileSync(stylesheetPath, 'utf8')
        .replaceAll(/@font-face\s*{(?=[^{}]*font-family:\s*["']?(?:Poppins|Inter)["']?\s*;)[^{}]*}/g, '');

      copyUiFontAssets(path.resolve(uiDistribution, 'assets'), assetsDirectory);

      fs.writeFileSync(stylesheetPath, stylesheet);
      fs.appendFileSync(stylesheetPath, `\n${fontStyles}`);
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
    outDir: './dist',
    emptyOutDir: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    // Node 25+ has its own localStorage, undefined by default, and Vitest 3 keeps it over jsdom's.
    poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
  },
}));
