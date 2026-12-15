import { type ServerType, serve } from '@hono/node-server';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '../logger';
import { clientAddress, forwardedAddress, socketAddress } from './client-address';

describe('forwardedAddress', () => {
  it.each([
    { header: '198.51.100.7', trustProxy: 1, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7', trustProxy: 1, address: '198.51.100.7' },
    { header: '198.51.100.7, 10.0.0.5', trustProxy: 2, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7, 10.0.0.5', trustProxy: 2, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7, 10.0.0.5, 10.0.0.6', trustProxy: 3, address: '198.51.100.7' },
    { header: '203.0.113.9,198.51.100.7 ,10.0.0.5', trustProxy: 2, address: '198.51.100.7' },
    { header: '2001:db8::7, 10.0.0.5', trustProxy: 2, address: '2001:db8::7' },
  ])('takes $address from "$header" behind $trustProxy', ({ header, trustProxy, address }) => {
    expect(forwardedAddress(header, trustProxy).address).toBe(address);
  });

  it.each([
    { entry: '198.51.100.7:50001', address: '198.51.100.7' },
    { entry: '[2001:db8::7]:50001', address: '2001:db8::7' },
    { entry: '[2001:db8::7]', address: '2001:db8::7' },
  ])('reduces $entry to its address', ({ entry, address }) => {
    expect(forwardedAddress(`${entry}, 10.0.0.5`, 2).address).toBe(address);
  });

  it.each([
    'unknown',
    '_hidden',
    '',
    '198.51.100.7:',
    '198.51.100.7:http',
    '[198.51.100.7]:50001',
    '[nonsense]',
    '999.1.1.1',
  ])('finds no address in "%s"', (entry) => {
    expect(forwardedAddress(`${entry}, 10.0.0.5`, 2).address).toBeNull();
  });

  // Without brackets nothing marks where the address ends, so the deploy README asks for a
  // gateway rule that writes no ports: a long port leaves no address, a short one a wrong address.
  it.each([
    { entry: '2001:db8::7:50001', address: null },
    { entry: '2001:db8::7:8080', address: '2001:db8::7:8080' },
  ])('cannot take the port off $entry', ({ entry, address }) => {
    expect(forwardedAddress(`${entry}, 10.0.0.5`, 2).address).toBe(address);
  });

  it.each([
    { header: undefined, entryCount: 0 },
    { header: '', entryCount: 0 },
    { header: '198.51.100.7', entryCount: 1 },
  ])('finds no address in a chain of $entryCount behind 2', ({ header, entryCount }) => {
    expect(forwardedAddress(header, 2)).toEqual({ address: null, entryCount });
  });

  it('reads nothing from the header when no proxy is trusted', () => {
    expect(forwardedAddress('198.51.100.7', 0).address).toBeNull();
  });
});

// The warning is once per process, so each case needs its own copy of the module.
async function load() {
  vi.resetModules();
  const { logger } = await import('../logger');
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  const { clientAddress } = await import('./client-address');

  const app = new Hono();
  app.get('/', (c) => c.json({ address: clientAddress(c, 2) ?? null }));
  const read = async (forwardedFor?: string) => {
    const response = await app.request('/', { headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {} });
    return ((await response.json()) as { address: string | null }).address;
  };
  return { read, warn };
}

describe('clientAddress', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('warns once when the chain is shorter than the trusted count', async () => {
    const { read, warn } = await load();

    await read('198.51.100.7');
    await read('198.51.100.8');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.any(String), { trustProxy: 2, entries: 1 });
  });

  it('warns when the trusted position holds no address', async () => {
    const { read, warn } = await load();

    expect(await read('unknown, 10.0.0.5')).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.any(String), { trustProxy: 2, entries: 2 });
  });

  it('does not warn when the trusted position holds the client', async () => {
    const { read, warn } = await load();

    expect(await read('198.51.100.7, 10.0.0.5')).toBe('198.51.100.7');
    expect(warn).not.toHaveBeenCalled();
  });
});

// app.request() has no socket, so only a listening server shows that the socket address is read at all.
describe('behind a listening server', () => {
  let server: ServerType | undefined;

  beforeEach(() => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((done) => (server ? server.close(done) : done(null)));
    server = undefined;
  });

  type Addresses = { client: string | null; socket: string | null };

  function listen(trustProxy: number): Promise<(forwardedFor: string) => Promise<Addresses>> {
    const app = new Hono();
    app.get('/', (c) => c.json({ client: clientAddress(c, trustProxy) ?? null, socket: socketAddress(c) ?? null }));
    return new Promise((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, ({ port }) => {
        resolve(async (forwardedFor) => {
          const response = await fetch(`http://127.0.0.1:${port}/`, {
            headers: { 'x-forwarded-for': forwardedFor, connection: 'close' },
          });
          return (await response.json()) as Addresses;
        });
      });
    });
  }

  it('takes the socket address as the client when no proxy is trusted', async () => {
    const read = await listen(0);

    expect(await read('203.0.113.9')).toEqual({ client: '127.0.0.1', socket: '127.0.0.1' });
  });

  it('gives no client when the chain is shorter than the trusted count, though a socket exists', async () => {
    const read = await listen(2);

    expect(await read('198.51.100.7')).toEqual({ client: null, socket: '127.0.0.1' });
  });
});
