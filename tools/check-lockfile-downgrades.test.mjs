import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { findDowngrades } from './check-lockfile-downgrades.mjs';

const lockfile = ({
  server = '2.1.13(hono@4.13.24)',
  serverRange = '^2.1.6',
  ai = '7.1.5',
  aiRange = '^7.1.3',
} = {}) => `
lockfileVersion: '9.0'

catalogs:
  default:
    ai:
      specifier: ${aiRange}
      version: ${ai}

importers:

  apps/backend:
    dependencies:
      '@hono/node-server':
        specifier: ${serverRange}
        version: ${server}
      ai:
        specifier: 'catalog:'
        version: ${ai}
      shared:
        specifier: workspace:*
        version: link:../../packages/shared

packages:

  '@hono/node-server@2.1.13':
    resolution: {integrity: sha512-x}
`;

test('reports a direct dependency that moved down inside an unchanged range', () => {
  assert.deepEqual(findDowngrades(lockfile(), lockfile({ server: '2.1.9(hono@4.13.26)' })), [
    'apps/backend @hono/node-server: 2.1.13(hono@4.13.24) -> 2.1.9(hono@4.13.26)',
  ]);
});

test('accepts an upgrade, an unchanged version and a downgrade that changes the range', () => {
  assert.deepEqual(findDowngrades(lockfile(), lockfile()), []);
  assert.deepEqual(findDowngrades(lockfile(), lockfile({ server: '2.2.0(hono@4.13.24)' })), []);
  assert.deepEqual(findDowngrades(lockfile(), lockfile({ server: '2.0.0', serverRange: '~2.0.0' })), []);
});

test('reports a catalog downgrade unless the catalog range changed', () => {
  assert.deepEqual(findDowngrades(lockfile(), lockfile({ ai: '7.1.4' })), ['default ai: 7.1.5 -> 7.1.4']);
  assert.deepEqual(findDowngrades(lockfile(), lockfile({ ai: '7.0.0', aiRange: '~7.0.0' })), []);
});

test('finds a downgrade in the real lockfile', () => {
  const real = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
  assert.deepEqual(findDowngrades(real, real), []);
  const lowered = real.replace(/^( {8}version: )\d+\.\d+\.\d+\(hono@/m, '$10.0.1(hono@');
  assert.notEqual(lowered, real);
  assert.equal(findDowngrades(real, lowered).length, 1);
});
