import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import svgr from 'vite-plugin-svgr';
import { configDefaults, defineConfig } from 'vitest/config';

import { sdkSourceAlias, serveSdk } from '../../packages/sdk/serve-sdk.mjs';

// A test with this name renders SDK internals the package does not export, so the SDK it imports has to be one
// module graph: its source, for values and for types (`tsconfig.sdk-source.json`). Every other test runs
// against the built SDK the app ships with.
const SDK_SOURCE_TESTS = 'src/**/*.sdk-source.test.{ts,tsx}';

// Reaching SDK source from a test on the built SDK would run two copies of the SDK side by side.
function rejectSdkSourceImports(): Plugin {
  return {
    name: 'ai-studio:reject-sdk-source-imports',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!source.includes('packages/sdk/src/')) return;
      throw new Error(`${importer} imports SDK source: name the test *.sdk-source.test.* so it runs against it.`);
    },
  };
}

export default defineConfig({
  plugins: [serveSdk(), svgr(), react()],
  server: {
    host: '127.0.0.1',
    port: 4201,
  },
  build: {
    rollupOptions: {},
    outDir: '../../dist/apps/ai-studio',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    workspace: [
      {
        extends: true,
        plugins: [rejectSdkSourceImports()],
        test: { name: 'sdk-dist', exclude: [...configDefaults.exclude, SDK_SOURCE_TESTS] },
      },
      {
        extends: true,
        resolve: { alias: sdkSourceAlias() },
        test: { name: 'sdk-source', include: [SDK_SOURCE_TESTS] },
      },
    ],
  },
});
