import { type ServerType, serve } from '@hono/node-server';
import { Hono } from 'hono';
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '../logger';
import { guardExecution } from './execution-guard';
import { verifyTurnstileToken } from './turnstile';

const env = vi.hoisted(() => ({ TRUST_PROXY: 2 }));
vi.mock('../env', () => ({ env }));
vi.mock('./turnstile', () => ({
  isTurnstileEnabled: () => true,
  verifyTurnstileToken: vi.fn(async () => true),
}));

async function guard(headers: Record<string, string>) {
  const app = new Hono();
  app.post('/', async (c) => (await guardExecution(c)) ?? c.json({ ok: true }));
  await app.request('/', { method: 'POST', headers: { 'cf-turnstile-token': 'token', ...headers } });
}

describe('guardExecution', () => {
  let warn: MockInstance;

  beforeEach(() => {
    env.TRUST_PROXY = 2;
    vi.mocked(verifyTurnstileToken).mockClear();
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('gives Turnstile the address at the trusted position', async () => {
    await guard({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7, 10.0.0.5' });

    expect(verifyTurnstileToken).toHaveBeenCalledWith('token', '198.51.100.7');
  });

  it.each(['cf-connecting-ip', 'x-real-ip'])('does not take the address from a client-sent %s', async (header) => {
    await guard({ [header]: '203.0.113.9' });

    expect(verifyTurnstileToken).toHaveBeenCalledWith('token', undefined);
  });

  it('does not read X-Forwarded-For when no proxy is trusted', async () => {
    env.TRUST_PROXY = 0;

    await guard({ 'x-forwarded-for': '203.0.113.9' });

    expect(verifyTurnstileToken).toHaveBeenCalledWith('token', undefined);
  });
});

// A socket exists only behind a listening server; here it is the proxy's when one is trusted.
describe('guardExecution behind a listening server', () => {
  let server: ServerType | undefined;
  let warn: MockInstance;

  beforeEach(() => {
    vi.mocked(verifyTurnstileToken).mockClear();
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    warn.mockRestore();
    await new Promise((done) => (server ? server.close(done) : done(null)));
    server = undefined;
  });

  function guardOverHttp(forwardedFor: string): Promise<void> {
    const app = new Hono();
    app.post('/', async (c) => (await guardExecution(c)) ?? c.json({ ok: true }));
    return new Promise((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, async ({ port }) => {
        await fetch(`http://127.0.0.1:${port}/`, {
          method: 'POST',
          headers: { 'cf-turnstile-token': 'token', 'x-forwarded-for': forwardedFor, connection: 'close' },
        });
        resolve();
      });
    });
  }

  it('gives Turnstile the socket address when no proxy is trusted', async () => {
    env.TRUST_PROXY = 0;

    await guardOverHttp('203.0.113.9');

    expect(verifyTurnstileToken).toHaveBeenCalledWith('token', '127.0.0.1');
  });

  it('gives Turnstile no address when the chain is shorter than the trusted count', async () => {
    env.TRUST_PROXY = 2;

    await guardOverHttp('198.51.100.7');

    expect(verifyTurnstileToken).toHaveBeenCalledWith('token', undefined);
  });
});
