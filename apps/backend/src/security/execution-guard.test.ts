import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  return vi.mocked(verifyTurnstileToken).mock.calls.at(-1)?.[1];
}

describe('guardExecution', () => {
  beforeEach(() => {
    env.TRUST_PROXY = 2;
    vi.mocked(verifyTurnstileToken).mockClear();
  });

  it('gives Turnstile the address at the trusted position', async () => {
    const remoteIp = await guard({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7, 10.0.0.5' });

    expect(remoteIp).toBe('198.51.100.7');
  });

  it.each(['cf-connecting-ip', 'x-real-ip'])('does not take the address from a client-sent %s', async (header) => {
    const remoteIp = await guard({ [header]: '203.0.113.9' });

    expect(remoteIp).toBeUndefined();
  });

  it('does not read X-Forwarded-For when no proxy is trusted', async () => {
    env.TRUST_PROXY = 0;

    const remoteIp = await guard({ 'x-forwarded-for': '203.0.113.9' });

    expect(remoteIp).toBeUndefined();
  });
});
