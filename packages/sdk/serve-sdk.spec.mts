// @vitest-environment node
// Vite resolves the config with esbuild, which refuses the jsdom environment the package tests use by default.
import path from 'node:path';
import { type InlineConfig, resolveConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { serveSdk } from './serve-sdk.mjs';

const sdkSource = path.resolve(import.meta.dirname, 'src/index.ts');
const appConfig: InlineConfig = { configFile: false, logLevel: 'silent', plugins: [serveSdk()] };

type Run = { mode?: string; isPreview?: boolean };

async function sdkEntryFor(command: 'serve' | 'build', { mode = 'development', isPreview = false }: Run = {}) {
  const config = await resolveConfig(appConfig, command, mode, mode, isPreview);
  const entryAlias = config.resolve.alias.find(
    ({ find }) => typeof find !== 'string' && find.test('@workflowbuilder/sdk'),
  );
  return entryAlias?.replacement;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('serveSdk', () => {
  it('leaves the SDK to its package exports unless WB_SDK_SOURCE=1 is set', async () => {
    vi.stubEnv('WB_SDK_SOURCE', '');

    expect(await sdkEntryFor('serve')).toBeUndefined();
  });

  it('serves the SDK from source in the dev server when WB_SDK_SOURCE=1 is set, with a warning', async () => {
    vi.stubEnv('WB_SDK_SOURCE', '1');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await sdkEntryFor('serve')).toBe(sdkSource);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not the build that ships'));
  });

  it('never builds an app from SDK source, even with WB_SDK_SOURCE=1 set', async () => {
    vi.stubEnv('WB_SDK_SOURCE', '1');

    expect(await sdkEntryFor('build')).toBeUndefined();
  });

  // An app alias to SDK source skips the SDK's CSS pipeline, and no app test would notice.
  it.each(['demo', 'ai-studio'])(
    'keeps apps/%s on the built SDK in its dev server and its build',
    async (app) => {
      vi.stubEnv('WB_SDK_SOURCE', '');
      const configFile = path.resolve(import.meta.dirname, '../../apps', app, 'vite.config.mts');
      const sdkSourceDirectory = path.resolve(import.meta.dirname, 'src');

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
    },
    60_000,
  );

  it('keeps tests and `vite preview` on the built SDK, even with WB_SDK_SOURCE=1 set', async () => {
    vi.stubEnv('WB_SDK_SOURCE', '1');

    expect(await sdkEntryFor('serve', { mode: 'test' })).toBeUndefined();
    expect(await sdkEntryFor('serve', { mode: 'production', isPreview: true })).toBeUndefined();
  });
});
