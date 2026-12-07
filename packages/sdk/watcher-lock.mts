import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// One lock per SDK checkout. Windows paths are case-insensitive, so `C:\` and `c:\` must name the same pipe.
export function watcherLockAddress(directory: string, platform: NodeJS.Platform = process.platform): string {
  const key = platform === 'win32' ? directory.toLowerCase() : directory;
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 12);
  // A socket path inside the repository can pass the 104-character limit of macOS.
  return platform === 'win32'
    ? String.raw`\\.\pipe\wb-sdk-watcher-` + hash
    : path.join(os.tmpdir(), `wb-sdk-watcher-${hash}.sock`);
}

function listen(address: string): Promise<net.Server | void> {
  return new Promise((resolve, reject) => {
    // The connection stays open: its close is how a waiting watcher learns that this process ended.
    const server = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.write(String(process.pid));
    });
    server.once('error', (error: NodeJS.ErrnoException) => (error.code === 'EADDRINUSE' ? resolve() : reject(error)));
    server.listen(address, () => resolve(server.unref()));
  });
}

type Owner = { pid: string; closed: Promise<void> };

function connect(address: string): Promise<Owner | void> {
  return new Promise((resolve) => {
    const socket = net.connect(address);
    const closed = new Promise<void>((resolveClosed) => socket.once('close', () => resolveClosed()));
    socket.once('data', (pid) => resolve({ pid: String(pid), closed }));
    // ECONNREFUSED: a socket file left by an owner that was killed. ENOENT: the owner stopped in between.
    socket.on('error', () => {});
    socket.once('close', () => resolve());
  });
}

/**
 * Resolves once this process owns `dist`: at once, or when the process that owns it ends, however it ends.
 * Two watchers on one `dist` break each other's declaration build, so a later one waits.
 */
export async function claimWatcherLock(address: string, log: (line: string) => void = console.log) {
  let isWaiting = false;
  for (;;) {
    const server = await listen(address);
    if (server) {
      if (isWaiting) log('sdk watcher taking over');
      return server;
    }
    const owner = await connect(address);
    if (!owner) {
      if (process.platform !== 'win32') fs.rmSync(address, { force: true });
      await new Promise((resolve) => setTimeout(resolve, 100));
      continue;
    }
    if (!isWaiting) log(`sdk watcher already running (pid ${owner.pid}); this one takes over when it stops`);
    isWaiting = true;
    await owner.closed;
  }
}
