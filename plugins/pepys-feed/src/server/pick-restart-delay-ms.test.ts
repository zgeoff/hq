import { expect, test } from 'bun:test';
import { pickRestartDelayMs } from './pick-restart-delay-ms.ts';

test.each([
  [0, 1000],
  [1, 1000],
  [2, 2000],
  [3, 4000],
  [6, 32_000],
  [7, 60_000],
  [40, 60_000],
])('it waits %i reads in a row for %i ms', (failuresInARow, delayMs) => {
  expect(pickRestartDelayMs(failuresInARow)).toBe(delayMs);
});
