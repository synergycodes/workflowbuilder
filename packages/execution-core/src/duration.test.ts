import { describe, expect, it } from 'vitest';

import { parseDuration } from './duration';

describe('parseDuration', () => {
  it.each([
    ['30s', 30_000],
    ['1.5h', 5_400_000],
    ['0s', 0],
    ['3652500d', 315_576_000_000_000],
    ['3652501d', undefined],
    ['-5m', undefined],
    ['1e3s', undefined],
    ['5', undefined],
    ['', undefined],
    [' 5d', undefined],
  ])('%j -> %j', (text, expected) => {
    expect(parseDuration(text)).toBe(expected);
  });
});
