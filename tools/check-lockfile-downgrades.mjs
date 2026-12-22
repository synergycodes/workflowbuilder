import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { ROOT, fail, run } from './release-shared.mjs';

const LOCKFILE = 'pnpm-lock.yaml';

function directVersions(lockfile) {
  const entries = new Map();
  let owner;
  let name;
  let specifier;
  for (const line of lockfile.split(/\r?\n/)) {
    if (line === 'packages:') break;
    const [, indent, key, value] = /^( *)([^\s:]+|'[^']+'):(?: (.*))?$/.exec(line) ?? [];
    if (key === undefined) continue;
    if (value === undefined) {
      if (indent.length === 2) owner = key;
      name = key.replaceAll("'", '');
    } else if (key === 'specifier') {
      specifier = value;
    } else if (key === 'version' && !specifier.startsWith("'catalog:")) {
      entries.set(`${owner} ${name}`, { specifier, version: value });
    }
  }
  return entries;
}

const parts = (version) => /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);

function isLower(version, than) {
  const [a, b] = [parts(version), parts(than)];
  if (!a || !b) return false;
  const index = a.findIndex((part, position) => part !== b[position]);
  return index !== -1 && a[index] < b[index];
}

export function findDowngrades(baseLockfile, headLockfile) {
  const base = directVersions(baseLockfile);
  return [...directVersions(headLockfile)]
    .filter(([key, { specifier, version }]) => {
      const before = base.get(key);
      return before?.specifier === specifier && isLower(version, before.version);
    })
    .map(([key, { version }]) => `${key}: ${base.get(key).version} -> ${version}`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const base = process.argv[2];
  if (!base) fail('Usage: node tools/check-lockfile-downgrades.mjs <base ref>');
  const { status, stdout, stderr } = run('git', ['show', `${base}:${LOCKFILE}`], { maxBuffer: 1 << 28 });
  if (status !== 0) fail(`Cannot read ${LOCKFILE} at ${base}: ${stderr.trim()}`);
  const downgrades = findDowngrades(stdout, readFileSync(path.join(ROOT, LOCKFILE), 'utf8'));
  if (downgrades.length > 0) {
    fail(
      [
        `${LOCKFILE} moves direct dependencies to a lower version although their range did not change:`,
        ...downgrades.map((line) => `  ${line}`),
        `Restore ${LOCKFILE} from the base branch, then run: pnpm install --lockfile-only --config.resolution-mode=lowest-direct`,
      ].join('\n'),
    );
  }
  console.log(`${LOCKFILE}: no direct dependency moved to a lower version.`);
}
