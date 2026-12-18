import type { Context } from 'hono';

import { env } from '../env';
import { clientAddress } from './client-address';
import { isTurnstileEnabled, verifyTurnstileToken } from './turnstile';

// Optional Turnstile bot verification; no-op when unconfigured. Returns a
// Response to short-circuit the request, or null to proceed. Rate limiting is
// handled by the execute rate-limit middleware in server.ts.
export async function guardExecution(c: Context): Promise<Response | null> {
  if (!isTurnstileEnabled()) {
    return null;
  }

  const token = c.req.header('cf-turnstile-token');
  if (!token) {
    return c.json({ code: 'verification_required', message: 'Bot verification is required to run a workflow.' }, 403);
  }

  const ok = await verifyTurnstileToken(token, clientAddress(c, env.TRUST_PROXY));
  if (!ok) {
    return c.json(
      { code: 'verification_failed', message: 'Bot verification failed. Please reload the page and try again.' },
      403,
    );
  }

  return null;
}
