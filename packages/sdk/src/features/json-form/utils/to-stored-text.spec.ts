import { describe, expect, it } from 'vitest';

import { toStoredText } from './to-stored-text';

describe('toStoredText', () => {
  it.each([[''], ['   '], ['\n\t'], [undefined]])('stores %j as undefined', (value) => {
    expect(toStoredText(value)).toBeUndefined();
  });

  it.each([[' a '], ['a\n'], ['{{global.x}}']])('keeps %j as written', (value) => {
    expect(toStoredText(value)).toBe(value);
  });
});
