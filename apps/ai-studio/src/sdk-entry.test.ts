// @vitest-environment node
// Vite resolves the config with esbuild, which refuses the jsdom environment the app tests use by default.
import path from 'node:path';
import { resolveConfig } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
});

// An alias to SDK source skips the SDK's CSS pipeline, and no other test would notice.
it('keeps the dev server and the build on the built SDK', async () => {
  vi.stubEnv('WB_SDK_SOURCE', '');
  const configFile = path.resolve(import.meta.dirname, '../vite.config.mts');
  const sdkSourceDirectory = path.resolve(import.meta.dirname, '../../../packages/sdk/src');

  for (const [command, mode] of [
    ['serve', 'development'],
    ['build', 'production'],
  ] as const) {
    const config = await resolveConfig({ configFile, logLevel: 'silent' }, command, mode, mode);
    const sdkSourceTargets = config.resolve.alias
      .map(({ replacement }) => path.resolve(replacement))
      .filter((target) => target.startsWith(sdkSourceDirectory));
    expect(sdkSourceTargets, `${command} config`).toEqual([]);
  }
}, 60_000);
