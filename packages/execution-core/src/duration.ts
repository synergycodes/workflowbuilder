const DURATION_PATTERN = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/;
const UNIT_MS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

// Under one nanosecond a protobuf Duration rounds to zero, which the server treats as unset.
export const MIN_DURATION_MS = 0.000_001;
// The protobuf Duration ceiling; above it `parseFloat` reaches Infinity.
export const MAX_DURATION_MS = 315_576_000_000 * UNIT_MS.s;

export function parseDuration(text: string): number | undefined {
  const match = DURATION_PATTERN.exec(text);
  if (match === null) return undefined;

  const milliseconds = Number.parseFloat(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
  return milliseconds >= 0 && milliseconds <= MAX_DURATION_MS ? milliseconds : undefined;
}
