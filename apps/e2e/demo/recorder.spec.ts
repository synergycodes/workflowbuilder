import { expect, test } from '@playwright/test';

import { frameDurations } from './recorder';

test('a cut shortens the frames it overlaps and drops the ones inside it', () => {
  const frames = [
    { name: 'a', at: 0 },
    { name: 'b', at: 1000 },
    { name: 'c', at: 1500 },
    { name: 'd', at: 3000 },
  ];
  expect(frameDurations(frames, 4000, [[800, 2000]])).toEqual([0.8, 0, 1, 1]);
});

test('a captured frame keeps its fixed time inside a cut and the time after the cut', () => {
  const frames = [
    { name: 'a', at: 0 },
    { name: 'b', at: 1200, fixed: 0.1 },
    { name: 'c', at: 1500, fixed: 0.1 },
    { name: 'd', at: 3000 },
  ];
  expect(frameDurations(frames, 4000, [[1000, 2000]])).toEqual([1, 0.1, 1.1, 1]);
});
