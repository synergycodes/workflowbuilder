import { type ServerType, serve } from '@hono/node-server';
import { Hono } from 'hono';
import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '../logger';
import { type RateLimitOptions, createRateLimitMiddleware } from './rate-limit';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeApp(overrides: Partial<RateLimitOptions> = {}) {
  let timestamp = 0;
  const app = new Hono();
  app.use(
    '/api/workflows/:id/execute',
    createRateLimitMiddleware({
      perMinute: 2,
      perDay: 5,
      trustedProxies: 1,
      now: () => timestamp,
      ...overrides,
    }),
  );
  app.post('/api/workflows/:id/execute', (c) => c.json({ ok: true }, 202));

  return {
    app,
    advance(ms: number) {
      timestamp += ms;
    },
    execute(ip = '203.0.113.7') {
      return app.request('/api/workflows/wf-1/execute', {
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
      });
    },
  };
}

describe('createRateLimitMiddleware', () => {
  it('allows requests under the limit', async () => {
    const { execute } = makeApp();

    const first = await execute();
    const second = await execute();
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
  });

  it('rejects with 429 and Retry-After once the minute limit is hit', async () => {
    const { execute, advance } = makeApp();

    await execute();
    await execute();
    advance(10_000);

    const response = await execute();
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('50');
    expect(await response.json()).toMatchObject({ code: 'rate_limited', retryAfterSeconds: 50 });
  });

  it('tracks each IP independently', async () => {
    const { execute } = makeApp();

    await execute('203.0.113.7');
    await execute('203.0.113.7');
    const blocked = await execute('203.0.113.7');
    const otherIp = await execute('198.51.100.9');
    expect(blocked.status).toBe(429);
    expect(otherIp.status).toBe(202);
  });

  it('resets the minute window after it elapses', async () => {
    const { execute, advance } = makeApp();

    await execute();
    await execute();
    const blocked = await execute();
    expect(blocked.status).toBe(429);

    advance(MINUTE_MS);
    const allowedAgain = await execute();
    expect(allowedAgain.status).toBe(202);
  });

  it('enforces the day limit across minute windows', async () => {
    const { execute, advance } = makeApp();

    for (let index = 0; index < 5; index++) {
      const allowed = await execute();
      expect(allowed.status).toBe(202);
      advance(MINUTE_MS);
    }

    const response = await execute();
    expect(response.status).toBe(429);
    // 5 minutes into the day window -> retry once the remaining day elapses
    expect(response.headers.get('Retry-After')).toBe(String((DAY_MS - 5 * MINUTE_MS) / 1000));
  });

  it('resets the day window after it elapses', async () => {
    const { execute, advance } = makeApp({ perMinute: 0 });

    for (let index = 0; index < 5; index++) {
      await execute();
    }
    const blocked = await execute();
    expect(blocked.status).toBe(429);

    advance(DAY_MS);
    const allowedAgain = await execute();
    expect(allowedAgain.status).toBe(202);
  });
});

// What each kind of proxy hands on, as seen with the shipped nginx config in front of an echo upstream.
const appends = (incoming: string | undefined, peer: string) => (incoming ? `${incoming}, ${peer}` : peer);
const replaces = (_incoming: string | undefined, peer: string) => peer;

const INGRESS = '10.0.0.5';

const topologies = [
  {
    name: 'our nginx alone',
    trustedProxies: 1,
    chain: (sent: string | undefined, client: string) => appends(sent, client),
  },
  {
    name: 'an ingress that appends',
    trustedProxies: 2,
    chain: (sent: string | undefined, client: string) => appends(appends(sent, client), INGRESS),
  },
  {
    name: 'an ingress that replaces',
    trustedProxies: 2,
    chain: (sent: string | undefined, client: string) => appends(replaces(sent, client), INGRESS),
  },
];

function post(port: number, forwardedFor: string | string[] | undefined): Promise<number> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/api/workflows/wf-1/execute',
        agent: false,
        // an array goes out as one header line per element
        headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
      },
      (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode ?? 0));
      },
    );
    outgoing.on('error', reject);
    outgoing.end();
  });
}

// app.request() has no socket, so the socket address and a header that arrives
// as several lines exist only behind a listening server.
describe('createRateLimitMiddleware behind a real server', () => {
  let server: ServerType | undefined;

  beforeEach(() => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((done) => (server ? server.close(done) : done(null)));
    server = undefined;
  });

  function listen(trustedProxies: number): Promise<(forwardedFor?: string | string[]) => Promise<number>> {
    const app = new Hono();
    app.use('/api/workflows/:id/execute', createRateLimitMiddleware({ perMinute: 2, perDay: 0, trustedProxies }));
    app.post('/api/workflows/:id/execute', (c) => c.json({ ok: true }, 202));
    return new Promise((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, ({ port }) => {
        resolve((forwardedFor) => post(port, forwardedFor));
      });
    });
  }

  it.each(topologies)(
    'gives no fresh bucket for a forged X-Forwarded-For behind $name',
    async ({ trustedProxies, chain }) => {
      const execute = await listen(trustedProxies);
      const client = '198.51.100.7';

      const statuses = [
        await execute(chain('203.0.113.1', client)),
        await execute(chain('203.0.113.2, 203.0.113.3', client)),
        await execute(chain('203.0.113.4', client)),
      ];

      expect(statuses).toEqual([202, 202, 429]);
    },
  );

  it.each(topologies)('limits two clients separately behind $name', async ({ trustedProxies, chain }) => {
    const execute = await listen(trustedProxies);

    await execute(chain(undefined, '198.51.100.7'));
    await execute(chain(undefined, '198.51.100.7'));
    const blocked = await execute(chain(undefined, '198.51.100.7'));
    const other = await execute(chain(undefined, '198.51.100.8'));

    expect([blocked, other]).toEqual([429, 202]);
  });

  it('reads a header sent as several lines as one chain', async () => {
    const execute = await listen(1);
    const client = '198.51.100.7';

    const statuses = [
      await execute(['203.0.113.1', client]),
      await execute(['203.0.113.2', client]),
      await execute(['203.0.113.3', client]),
    ];

    expect(statuses).toEqual([202, 202, 429]);
  });

  // Azure Application Gateway appends `IP:port`; kept, the port would be a new bucket per connection.
  it('gives no fresh bucket for a new source port', async () => {
    const execute = await listen(2);

    const statuses = [
      await execute(appends('198.51.100.7:50001', INGRESS)),
      await execute(appends('198.51.100.7:50002', INGRESS)),
      await execute(appends('198.51.100.7:50003', INGRESS)),
    ];

    expect(statuses).toEqual([202, 202, 429]);
  });

  // TRUST_PROXY counts a proxy that is not there: nothing tells the clients apart,
  // so they share the socket address instead of each getting the bucket they ask for.
  it('puts every client in one bucket when the chain is shorter than the trusted count', async () => {
    const execute = await listen(2);

    const statuses = [
      await execute(appends(undefined, '198.51.100.7')),
      await execute(appends(undefined, '198.51.100.8')),
      await execute(appends(undefined, '198.51.100.9')),
    ];

    expect(statuses).toEqual([202, 202, 429]);
  });

  it('keys on the socket address and ignores the header when no proxy is trusted', async () => {
    const execute = await listen(0);

    const statuses = [await execute('203.0.113.1'), await execute('203.0.113.2'), await execute()];

    expect(statuses).toEqual([202, 202, 429]);
  });
});
