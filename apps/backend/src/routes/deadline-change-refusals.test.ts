import { describe, expect, it } from 'vitest';

import { DEADLINE_CHANGE_REFUSALS, DEADLINE_CHANGE_REFUSAL_STATUS } from './deadline-change-refusals';

describe('due-time change refusals', () => {
  it('every code is answered in at least one situation', () => {
    const answered = new Set(Object.values(DEADLINE_CHANGE_REFUSALS).map((refusal) => refusal.code));

    expect([...answered].sort()).toEqual(Object.keys(DEADLINE_CHANGE_REFUSAL_STATUS).sort());
  });
});
