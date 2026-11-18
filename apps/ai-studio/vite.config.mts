import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import svgr from 'vite-plugin-svgr';
import { configDefaults, defineConfig } from 'vitest/config';

import { sdkSourceAlias, serveSdk } from '../../packages/sdk/serve-sdk.mjs';

// These tests render SDK internals that the package does not export, so the SDK they import has to be the
// same module graph: its source. Every other test runs against the built SDK the app ships with.
function testsImportingSdkSource(): string[] {
  return fs
    .globSync('src/**/*.test.{ts,tsx}', { cwd: import.meta.dirname })
    .filter((file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8').includes('packages/sdk/src/'));
}

const sdkSourceTests = testsImportingSdkSource();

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
        test: { name: 'sdk-dist', exclude: [...configDefaults.exclude, ...sdkSourceTests] },
      },
      {
        extends: true,
        resolve: { alias: sdkSourceAlias() },
        test: { name: 'sdk-source', include: sdkSourceTests },
      },
    ],
  },
});
