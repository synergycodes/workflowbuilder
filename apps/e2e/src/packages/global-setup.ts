import { cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { startProcess } from '../stack/child-process';
import { assertPortFree } from '../stack/ports';
import { stopOnSignal } from '../stack/stop-on-signal';
import { packagesSettings as settings } from './settings';

type Cleanup = () => Promise<void>;

// pnpm hands its own configuration to scripts as npm_config_*; npm would read it as its own.
function consumerEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_(config|package)_/i.test(name)));
}

async function buildConsumer(directory: string, cleanups: Cleanup[]) {
  const logDirectory = settings.logDirectory;

  for (const packageDirectory of settings.packages) {
    // `pack` runs the package's `prepare`, so the tarball holds a fresh production build, as a release would.
    await startProcess({
      name: `pack-${path.basename(packageDirectory)}`,
      command: 'pnpm',
      args: ['pack', '--pack-destination', directory],
      cwd: path.join(settings.repoDirectory, packageDirectory),
      env: process.env,
      logDirectory,
      timeoutMs: 300_000,
    });
  }
  const files = await readdir(directory);
  const tarballs = files.filter((file) => file.endsWith('.tgz')).map((file) => `../${file}`);

  const app = path.join(directory, 'app');
  await cp(settings.templateDirectory, app, { recursive: true });

  const inApp = { cwd: app, env: consumerEnv(), logDirectory };
  // Two separate packages, the way a customer installs them. No install scripts: this is registry code
  // outside the lockfile, and nothing here needs one.
  await startProcess({
    ...inApp,
    name: 'install',
    command: 'npm',
    args: ['install', ...tarballs, '--ignore-scripts', '--no-audit', '--no-fund'],
    timeoutMs: 300_000,
  });
  // The consumer has no lockfile of its own, so this is the only record of what a run resolved.
  await cp(path.join(app, 'package-lock.json'), path.join(logDirectory, 'resolved-package-lock.json'));
  // `--no` refuses a registry download: each tool is the one just installed.
  await startProcess({ ...inApp, name: 'typecheck', command: 'npx', args: ['--no', 'tsc'], timeoutMs: 120_000 });
  await startProcess({ ...inApp, name: 'build', command: 'npx', args: ['--no', 'vite', 'build'], timeoutMs: 180_000 });

  const preview = await startProcess({
    ...inApp,
    name: 'preview',
    command: 'npx',
    args: ['--no', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(settings.appPort), '--strictPort'],
    readyText: 'Local:',
    timeoutMs: 30_000,
  });
  cleanups.push(preview.stop);
}

export default async function globalSetup(): Promise<Cleanup> {
  if (process.platform === 'win32') {
    throw new Error('pnpm e2e:packages runs on macOS and Linux only. On Windows, run it inside WSL2.');
  }
  await assertPortFree(settings.appPort, 'packages consumer', 'E2E_PACKAGES_PORT');
  await rm(settings.logDirectory, { recursive: true, force: true });
  await mkdir(settings.logDirectory, { recursive: true });

  // Outside the repository, so nothing resolves from the workspace's node_modules.
  const directory = await mkdtemp(path.join(os.tmpdir(), 'wb-packages-consumer-'));
  const cleanups: Cleanup[] = [() => rm(directory, { recursive: true, force: true })];

  let stopping: Promise<void> | undefined;

  async function stopAll() {
    for (const cleanup of cleanups.reverse()) await cleanup();
  }

  const stopConsumer = () => (stopping ??= stopAll());
  stopOnSignal(stopConsumer);

  try {
    await buildConsumer(directory, cleanups);
  } catch (error) {
    await stopConsumer();
    throw error;
  }
  return stopConsumer;
}
