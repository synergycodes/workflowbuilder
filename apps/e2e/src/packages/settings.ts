import path from 'node:path';

import { port } from '../stack/settings';

const workspaceDirectory = path.resolve(import.meta.dirname, '../..');
const appPort = port('E2E_PACKAGES_PORT', 4321);

export const packagesSettings = {
  repoDirectory: path.resolve(workspaceDirectory, '../..'),
  templateDirectory: path.join(workspaceDirectory, 'packages-consumer'),
  outputDirectory: path.join(workspaceDirectory, 'test-results', 'packages'),
  logDirectory: path.join(workspaceDirectory, 'test-results', 'packages-logs'),
  /** Packed and installed in this order; the consumer depends on each as its own package. */
  packages: ['packages/ui', 'packages/sdk'],
  appPort,
  appUrl: `http://127.0.0.1:${appPort}`,
};
