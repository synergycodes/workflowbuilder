import { afterEach, describe, expect, it, vi } from 'vitest';

import { env as shape } from './env';

const booted = vi.hoisted(() => ({ fetch: undefined as ((request: Request) => Promise<Response>) | undefined }));

vi.mock('dotenv/config', () => ({}));
vi.mock('@hono/node-server', () => ({
  serve: (options: { fetch: (request: Request) => Promise<Response> }) => {
    booted.fetch = options.fetch;
  },
}));
vi.mock('./db/migrate', () => ({ runMigrations: async () => {} }));

// server.ts wires env into the middleware at module load, so every case boots a fresh copy.
async function boot(trustProxy: string) {
  vi.resetModules();
  for (const name of Object.keys(shape)) {
    // eslint-disable-next-line unicorn/no-useless-undefined
    vi.stubEnv(name, undefined);
  }
  vi.stubEnv('WB_AUTH_PORT', 'allow-all');
  vi.stubEnv('RATE_LIMIT_EXECUTE_PER_MINUTE', '2');
  vi.stubEnv('TRUST_PROXY', trustProxy);
  const { logger } = await import('./logger');
  vi.spyOn(logger, 'info').mockImplementation(() => {});
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
  await import('./server');
  const fetch = booted.fetch!;

  return async (forwardedFor: string) => {
    const response = await fetch(
      new Request('http://backend/api/workflows/check/execute', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': forwardedFor },
        body: '{}',
      }),
    );
    return { status: response.status, hsts: response.headers.get('strict-transport-security') };
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// The first boot imports the whole backend, which takes seconds.
describe('server wiring', { timeout: 30_000 }, () => {
  it('gives a client behind an appending ingress no fresh bucket for a forged entry', async () => {
    const execute = await boot('2');

    const statuses = [];
    for (const forged of ['203.0.113.1', '203.0.113.2', '203.0.113.3']) {
      const { status } = await execute(`${forged}, 198.51.100.7, 10.0.0.5`);
      statuses.push(status);
    }

    expect(statuses).toEqual([400, 400, 429]);
  });

  it('keeps two clients behind one ingress in separate buckets', async () => {
    const execute = await boot('2');

    await execute('198.51.100.7, 10.0.0.5');
    await execute('198.51.100.7, 10.0.0.5');

    expect(await execute('198.51.100.7, 10.0.0.5')).toMatchObject({ status: 429 });
    expect(await execute('198.51.100.8, 10.0.0.5')).toMatchObject({ status: 400 });
  });

  it('sends HSTS when one proxy is trusted', async () => {
    const execute = await boot('1');

    expect(await execute('198.51.100.7')).toMatchObject({ hsts: expect.stringContaining('max-age=') });
  });

  it('sends no HSTS when no proxy is trusted', async () => {
    const execute = await boot('0');

    expect(await execute('198.51.100.7')).toMatchObject({ hsts: null });
  });
});
