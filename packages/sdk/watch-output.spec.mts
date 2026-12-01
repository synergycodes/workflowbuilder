// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Plugin } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { watchOutput } from './vite.config.mjs';

type Hook = 'buildStart' | 'writeBundle' | 'closeBundle';

function runHook(plugin: Plugin, name: Hook, context: object = {}) {
  const hook = plugin[name] as (() => unknown) | { handler: () => unknown };
  return (typeof hook === 'function' ? hook : hook.handler).call(context);
}

// writeBundle writes nothing here: without generateBundle there is no deferred output.
function runBuild(plugin: Plugin, watchFiles: string[], saveDuringBuild = () => {}) {
  runHook(plugin, 'buildStart');
  saveDuringBuild();
  runHook(plugin, 'writeBundle');
  runHook(plugin, 'closeBundle', { getWatchFiles: () => watchFiles });
}

function sourceFile(name: string) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sdk-watch-output-')), name);
  fs.writeFileSync(file, '');
  fs.utimesSync(file, new Date(0), new Date(0));
  return file;
}

function save(file: string) {
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(file, later, later);
}

describe('watchOutput', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names a file saved during the first build, which Rollup does not watch yet', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const saved = sourceFile('en.ts');
    const untouched = sourceFile('pl.ts');

    runBuild(watchOutput(), [saved, untouched, '\0virtual:module', `${saved}?inline`], () => save(saved));

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^sdk dist stale: .*en\.ts changed during the first build, save it again$/),
    );
  });

  it('stays quiet about saves during later builds, which Rollup does watch', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const file = sourceFile('en.ts');
    const plugin = watchOutput();

    runBuild(plugin, [file]);
    runBuild(plugin, [file], () => save(file));

    expect(warn).not.toHaveBeenCalled();
  });
});
