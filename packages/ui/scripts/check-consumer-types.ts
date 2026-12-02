import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const packageDirectory = path.resolve(import.meta.dirname, '..');
const modes = [
  { moduleResolution: 'node16', module: 'node16' },
  { moduleResolution: 'nodenext', module: 'nodenext' },
  { moduleResolution: 'bundler', module: 'esnext' },
];

type PackageJson = {
  name: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const manifest = JSON.parse(readFileSync(path.join(packageDirectory, 'package.json'), 'utf8')) as PackageJson;
const workDirectory = mkdtempSync(path.join(tmpdir(), 'wb-ui-consumer-types-'));

try {
  const consumerDirectory = installPackedPackage(workDirectory);
  const failures = modes.flatMap((mode) => typecheck(consumerDirectory, mode));

  if (failures.length > 0) {
    console.error(failures.join('\n\n'));
    process.exitCode = 1;
  } else {
    console.log(`${manifest.name} types resolve under ${modes.map((mode) => mode.moduleResolution).join(', ')}`);
  }
} finally {
  rmSync(workDirectory, { recursive: true, force: true });
}

function installPackedPackage(directory: string): string {
  if (!existsSync(path.join(packageDirectory, 'dist/index.d.ts'))) {
    throw new Error(`${packageDirectory}/dist has no index.d.ts: build the package first`);
  }
  execFileSync('pnpm', ['pack', '--pack-destination', directory], {
    cwd: packageDirectory,
    env: { ...process.env, npm_config_ignore_scripts: 'true' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const tarball = readdirSync(directory).find((file) => file.endsWith('.tgz'));
  if (!tarball) throw new Error(`pnpm pack left no tarball in ${directory}`);
  execFileSync('tar', ['-xzf', tarball], { cwd: directory });

  const consumerDirectory = path.join(directory, 'consumer');
  const installedPackage = path.join(consumerDirectory, 'node_modules', manifest.name);
  mkdirSync(path.dirname(installedPackage), { recursive: true });
  renameSync(path.join(directory, 'package'), installedPackage);

  const installed = (dependency: string) => path.join(packageDirectory, 'node_modules', dependency);
  const peers = Object.keys(manifest.peerDependencies ?? {});
  const peerTypes = peers.map((peer) => `@types/${peer}`).filter((types) => existsSync(installed(types)));
  for (const dependency of [...Object.keys(manifest.dependencies ?? {}), ...peers, ...peerTypes]) {
    const source = installed(dependency);
    if (!existsSync(source)) throw new Error(`${dependency} is not installed in ${packageDirectory}`);
    const target = path.join(consumerDirectory, 'node_modules', dependency);
    mkdirSync(path.dirname(target), { recursive: true });
    symlinkSync(realpathSync(source), target, 'dir');
  }

  const subpaths = readdirSync(path.join(installedPackage, 'dist/components'));
  const imports = [manifest.name, ...subpaths.map((subpath) => `${manifest.name}/${subpath}`)];
  writeFileSync(path.join(consumerDirectory, 'package.json'), JSON.stringify({ type: 'module', private: true }));
  writeFileSync(
    path.join(consumerDirectory, 'consumer.mts'),
    imports.map((specifier, index) => `export * as entry${index} from '${specifier}';`).join('\n'),
  );

  return consumerDirectory;
}

function typecheck(consumerDirectory: string, mode: (typeof modes)[number]): string[] {
  const configPath = path.join(consumerDirectory, `tsconfig.${mode.moduleResolution}.json`);
  writeFileSync(
    configPath,
    JSON.stringify({
      compilerOptions: { ...mode, target: 'es2022', strict: true, noEmit: true, skipLibCheck: false },
      files: ['consumer.mts'],
    }),
  );

  const tsc = path.join(packageDirectory, 'node_modules/typescript/bin/tsc');
  try {
    execFileSync(process.execPath, [tsc, '-p', configPath, '--pretty', 'false'], {
      cwd: consumerDirectory,
      encoding: 'utf8',
    });
    return [];
  } catch (error) {
    const output = (error as { stdout?: string }).stdout ?? String(error);
    return [`moduleResolution ${mode.moduleResolution}:\n${output.trim()}`];
  }
}
