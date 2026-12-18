import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { isIP } from 'node:net';

import { logger } from '../logger';

type ForwardedAddress = {
  address: string | null;
  entryCount: number;
};

// Azure Application Gateway writes `IP:port`, and the port changes with every connection.
// IPv6 with a port and no brackets is not handled, see client-address.test.ts and the deploy README.
function addressOf(entry: string): string | null {
  if (isIP(entry) !== 0) {
    return entry;
  }
  const bracketed = /^\[(.+)\](?::\d+)?$/.exec(entry);
  if (bracketed) {
    return isIP(bracketed[1]) === 6 ? bracketed[1] : null;
  }
  const withPort = /^(.+):\d+$/.exec(entry);
  return withPort && isIP(withPort[1]) === 4 ? withPort[1] : null;
}

// Counted from the right: our proxies wrote the last `trustProxy` entries, the client
// everything left of them. See deploy/ai-studio/README.md, "Behind a proxy".
export function forwardedAddress(header: string | undefined, trustProxy: number): ForwardedAddress {
  const entries = header ? header.split(',').map((entry) => entry.trim()) : [];
  const entry = trustProxy > 0 ? entries.at(-trustProxy) : undefined;
  return { address: entry === undefined ? null : addressOf(entry), entryCount: entries.length };
}

let warned = false;

export function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    // no underlying socket (app.request() in tests)
    return undefined;
  }
}

// Undefined when a proxy is trusted and its header does not name the client: the socket is
// then that proxy, and a caller must not pass it on as the client.
export function clientAddress(c: Context, trustProxy: number): string | undefined {
  if (trustProxy <= 0) {
    return socketAddress(c);
  }
  const forwarded = forwardedAddress(c.req.header('x-forwarded-for'), trustProxy);
  if (forwarded.address) {
    return forwarded.address;
  }
  if (!warned) {
    warned = true;
    logger.warn('no client address at the trusted X-Forwarded-For position, check TRUST_PROXY', {
      trustProxy,
      entries: forwarded.entryCount,
    });
  }
  return undefined;
}
