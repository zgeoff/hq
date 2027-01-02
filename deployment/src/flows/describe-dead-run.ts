import type { Run } from '@boxxy/kit';

// Why a run in this state never resolves, or null when it still can. A flow that awaits such a run
// holds its item.
export function describeDeadRun(
  state: ReturnType<Run<unknown>['state']>,
  key: string,
): string | null {
  if (state === 'used-up') {
    return `budget used up: ${key}`;
  }

  return state === 'cancelled' ? `run cancelled: ${key}` : null;
}
