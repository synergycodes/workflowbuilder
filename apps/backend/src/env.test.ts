import { afterEach, describe, expect, it, vi } from 'vitest';

import { env as shape } from './env';

// The keys of `env` are the variable names, so a variable added to env.ts is
// cleared here without anyone remembering to list it.
const ENV_NAMES = Object.keys(shape);

// env.ts reads process.env once at module load, so every case needs a fresh module
// and a clean environment: whatever the runner's shell carries is unset first.
async function loadEnv(values: Record<string, string>) {
  vi.resetModules();
  for (const name of ENV_NAMES) {
    // undefined is Vitest's delete signal, and unstubAllEnvs restores the variable
    // eslint-disable-next-line unicorn/no-useless-undefined
    vi.stubEnv(name, undefined);
  }
  for (const [name, value] of Object.entries(values)) {
    vi.stubEnv(name, value);
  }
  const module = await import('./env');
  return module.env;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('loadEnv', () => {
  it('ignores variables inherited from the runner', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'ambient-secret');

    const env = await loadEnv({});

    expect(env.TURNSTILE_SECRET_KEY).toBeNull();
  });
});

describe('local defaults', () => {
  // Not `localhost`: on some Windows / Node configs it resolves to ::1 first, which the
  // IPv4-only docker mapping rejects. See local-dev-binding.decision-log.md.
  it.each(['HOST', 'DATABASE_URL'] as const)('spells the loopback address of %s as 127.0.0.1', async (name) => {
    const env = await loadEnv({});

    expect(env[name]).toContain('127.0.0.1');
  });

  it('serves port 3001', async () => {
    const env = await loadEnv({});

    expect(env.PORT).toBe(3001);
  });

  it('reads a port that is set', async () => {
    const env = await loadEnv({ PORT: '8080' });

    expect(env.PORT).toBe(8080);
  });

  it('reads a database url that is set', async () => {
    const url = 'postgresql://wb:wb@app-db:5432/workflow_builder';
    const env = await loadEnv({ DATABASE_URL: url });

    expect(env.DATABASE_URL).toBe(url);
  });
});

describe('TRUST_PROXY', () => {
  it.each([
    { value: 'true', proxies: 1 },
    { value: '1', proxies: 1 },
    { value: '2', proxies: 2 },
    { value: '3', proxies: 3 },
  ])('trusts $proxies on $value', async ({ value, proxies }) => {
    const env = await loadEnv({ TRUST_PROXY: value });

    expect(env.TRUST_PROXY).toBe(proxies);
  });

  it.each(['false', '0', ''])('trusts no proxy on "%s"', async (value) => {
    const env = await loadEnv({ TRUST_PROXY: value });

    expect(env.TRUST_PROXY).toBe(0);
  });

  it('trusts no proxy when unset', async () => {
    const env = await loadEnv({});

    expect(env.TRUST_PROXY).toBe(0);
  });

  // Read as "none", a typo behind a proxy would put every client in one rate-limit bucket without a word.
  it.each(['TRUE', 'True', 'yes', '-1', '1.5', ' 2', 'two'])('refuses "%s"', async (value) => {
    await expect(loadEnv({ TRUST_PROXY: value })).rejects.toThrow(/TRUST_PROXY/);
  });
});

describe('execute rate limits', () => {
  // server.ts mounts the limiter only when one of them is above zero, so the default
  // has to be the number 0 rather than NaN — `Number('')` and `Number(undefined)` differ.
  it.each(['RATE_LIMIT_EXECUTE_PER_MINUTE', 'RATE_LIMIT_EXECUTE_PER_DAY'] as const)(
    'leaves %s disabled by default',
    async (name) => {
      const env = await loadEnv({});

      expect(env[name]).toBe(0);
    },
  );

  it('reads both limits when they are set', async () => {
    const env = await loadEnv({ RATE_LIMIT_EXECUTE_PER_MINUTE: '10', RATE_LIMIT_EXECUTE_PER_DAY: '50' });

    expect(env).toMatchObject({ RATE_LIMIT_EXECUTE_PER_MINUTE: 10, RATE_LIMIT_EXECUTE_PER_DAY: 50 });
  });
});

describe('ENABLE_WB_LISTING', () => {
  // Off unless opted in: a deployment whose only secret is the random id must not list every id.
  it('lists on true', async () => {
    const env = await loadEnv({ ENABLE_WB_LISTING: 'true' });

    expect(env.ENABLE_WB_LISTING).toBe(true);
  });

  it.each(['TRUE', 'True', '1', 'yes', 'enabled', ''])('does not list on %s', async (value) => {
    const env = await loadEnv({ ENABLE_WB_LISTING: value });

    expect(env.ENABLE_WB_LISTING).toBe(false);
  });

  it('does not list when unset', async () => {
    const env = await loadEnv({});

    expect(env.ENABLE_WB_LISTING).toBe(false);
  });
});

describe('ALLOWED_ORIGINS', () => {
  // Unset means local dev with the frontend on another port, so every origin is let in.
  it('allows every origin when unset', async () => {
    const env = await loadEnv({});

    expect(env.ALLOWED_ORIGINS).toBeNull();
  });

  it('allows no cross-origin caller when empty', async () => {
    const env = await loadEnv({ ALLOWED_ORIGINS: '' });

    expect(env.ALLOWED_ORIGINS).toEqual([]);
  });

  it('reads a comma-separated list, trimmed, with empty entries dropped', async () => {
    const env = await loadEnv({ ALLOWED_ORIGINS: ' https://studio.example.com, http://localhost:4201,, ' });

    expect(env.ALLOWED_ORIGINS).toEqual(['https://studio.example.com', 'http://localhost:4201']);
  });

  // The browser sends a bare lower-case origin, so an entry copied from the address bar must still match.
  it('reduces each entry to its origin', async () => {
    const env = await loadEnv({ ALLOWED_ORIGINS: 'https://Studio.example.com/, http://localhost:4201/app?x=1' });

    expect(env.ALLOWED_ORIGINS).toEqual(['https://studio.example.com', 'http://localhost:4201']);
  });

  it('refuses an entry that is not a URL', async () => {
    await expect(loadEnv({ ALLOWED_ORIGINS: 'studio.example.com' })).rejects.toThrow(/ALLOWED_ORIGINS/);
  });

  // `localhost:4201` parses with `localhost:` as its scheme and the opaque origin "null",
  // which would admit requests from sandboxed iframes and file:// pages.
  it.each(['localhost:4201', 'ftp://studio.example.com'])(
    'refuses %s, which is not an http(s) origin',
    async (entry) => {
      await expect(loadEnv({ ALLOWED_ORIGINS: entry })).rejects.toThrow(/not an http\(s\) origin/);
    },
  );
});

describe('TURNSTILE_SECRET_KEY', () => {
  it('reads a secret that is set', async () => {
    const env = await loadEnv({ TURNSTILE_SECRET_KEY: 'secret' });

    expect(env.TURNSTILE_SECRET_KEY).toBe('secret');
  });
});
