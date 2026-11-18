import { defineConfig, devices } from '@playwright/test';

import { packagesSettings as settings } from './src/packages/settings';

const isCi = Boolean(process.env['CI']);

// The packed @workflowbuilder/sdk and @workflowbuilder/ui in a consumer app outside the repo: README "Packed packages".
export default defineConfig({
  testDir: './packages-tests',
  outputDir: settings.outputDirectory,
  globalSetup: './src/packages/global-setup.ts',
  fullyParallel: true,
  retries: 0,
  forbidOnly: isCi,
  timeout: 30_000,
  reporter: isCi
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report/packages' }]]
    : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/packages' }]],
  use: {
    baseURL: settings.appUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
