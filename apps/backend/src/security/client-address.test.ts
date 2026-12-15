import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { forwardedAddress } from './client-address';

describe('forwardedAddress', () => {
  it.each([
    { header: '198.51.100.7', trustedProxies: 1, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7', trustedProxies: 1, address: '198.51.100.7' },
    { header: '198.51.100.7, 10.0.0.5', trustedProxies: 2, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7, 10.0.0.5', trustedProxies: 2, address: '198.51.100.7' },
    { header: '203.0.113.9, 198.51.100.7, 10.0.0.5, 10.0.0.6', trustedProxies: 3, address: '198.51.100.7' },
    { header: '203.0.113.9,198.51.100.7 ,10.0.0.5', trustedProxies: 2, address: '198.51.100.7' },
    { header: '2001:db8::7, 10.0.0.5', trustedProxies: 2, address: '2001:db8::7' },
  ])('takes $address from "$header" behind $trustedProxies', ({ header, trustedProxies, address }) => {
    expect(forwardedAddress(header, trustedProxies).address).toBe(address);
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

  it.each([
    { header: undefined, entries: 0 },
    { header: '', entries: 0 },
    { header: '198.51.100.7', entries: 1 },
  ])('finds no address in a chain of $entries behind 2', ({ header, entries }) => {
    expect(forwardedAddress(header, 2)).toEqual({ address: null, entries });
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
