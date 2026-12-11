import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import { fill } from '../domain/decision/decision-issues';

type RefusalEntry<TCode extends string> = { code: TCode; message: string; headers?: Record<string, string> };

// One answer shape for every route that refuses by table: `{ code, message, ...extra }`, the code's status and headers.
export function refusalWriter<TRefusal extends string, TCode extends string>(
  refusals: Record<TRefusal, RefusalEntry<TCode>>,
  statuses: Record<TCode, ContentfulStatusCode>,
) {
  return (
    c: Context,
    refusal: TRefusal,
    { value, extra }: { value?: string; extra?: Record<string, unknown> } = {},
  ) => {
    const entry: RefusalEntry<TCode> = refusals[refusal];
    return c.json(
      { code: entry.code, message: fill(entry.message, value), ...extra },
      statuses[entry.code],
      entry.headers,
    );
  };
}
