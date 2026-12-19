const baseDelayMs = 1000;
const maxDelayMs = 60_000;

// The wait before the next read, which doubles with each read in a row that didn't open a live
// connection, and stops growing at a minute.
export function pickRestartDelayMs(failuresInARow: number): number {
  return Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, failuresInARow - 1));
}
