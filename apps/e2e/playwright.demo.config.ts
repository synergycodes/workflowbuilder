import { defineConfig, devices } from '@playwright/test';

// The README demo recording: run by hand against an AI Studio that is already up, never by `pnpm e2e`.
export default defineConfig({
  testDir: './demo',
  outputDir: './test-results/demo/playwright',
  workers: 1,
  retries: 0,
  // A real model answers during the recording, and its wait is cut from the GIF.
  timeout: 20 * 60_000,
  expect: { timeout: 8 * 60_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env['DEMO_APP_URL'] || 'http://localhost:4201',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  },
});
