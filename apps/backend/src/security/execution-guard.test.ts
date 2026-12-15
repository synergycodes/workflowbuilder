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
