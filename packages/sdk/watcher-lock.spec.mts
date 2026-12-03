// @vitest-environment node
import fs from 'node:fs';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { claimWatcherLock, watcherLockAddress } from './watcher-lock.mjs';

const servers: net.Server[] = [];

function uniqueAddress() {
  return watcherLockAddress(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sdk-watcher-lock-')));
}

// A server closes without dropping its connections; the owner's process ending drops them all.
function endOwner(server: net.Server, connections: net.Socket[]) {
  for (const socket of connections) socket.destroy();
  server.close();
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe('watcherLockAddress', () => {
  it('names one pipe for one Windows directory, whatever the letter case', () => {
    expect(watcherLockAddress(String.raw`C:\repo\packages\sdk`, 'win32')).toBe(
      watcherLockAddress(String.raw`c:\Repo\packages\sdk`, 'win32'),
    );
    expect(watcherLockAddress(String.raw`C:\repo\packages\sdk`, 'win32')).toMatch(/^\\\\\.\\pipe\\wb-sdk-watcher-/);
  });

  it('names different locks for different checkouts', () => {
    expect(watcherLockAddress('/a/packages/sdk', 'linux')).not.toBe(watcherLockAddress('/b/packages/sdk', 'linux'));
  });
});

describe('claimWatcherLock', () => {
  it('lets a second watcher wait and take over when the owner ends', async () => {
    const address = uniqueAddress();
    const owner = await claimWatcherLock(address, () => {});
    const connections: net.Socket[] = [];
    owner.on('connection', (socket) => connections.push(socket));

    const log = vi.fn();
    let tookOver = false;
    const second = claimWatcherLock(address, log).then((server) => {
      tookOver = true;
      servers.push(server);
    });

    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith(
        `sdk watcher already running (pid ${process.pid}); this one takes over when it stops`,
      ),
    );
    expect(tookOver).toBe(false);

    endOwner(owner, connections);
    await second;

    expect(log).toHaveBeenLastCalledWith('sdk watcher taking over');
  });

  it.skipIf(process.platform === 'win32')('claims a socket file left by an owner that was killed', async () => {
    const address = uniqueAddress();
    fs.writeFileSync(address, '');

    servers.push(await claimWatcherLock(address, () => {}));
  });
});
