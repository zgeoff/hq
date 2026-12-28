import { alertClearedMessage, alertFeedCaller } from '../constants.ts';

// what the item's history and wanted runs say, in the fields the choice reads
export interface ItemProgress {
  readonly entries: readonly {
    readonly kind: string;
    readonly name?: unknown;
    readonly by?: unknown;
  }[];
  readonly wanted: readonly { readonly state: string }[];
}

// `close`: no run of the item has started. `tell`: one has, and the feed has sent the item no
// alert-cleared message. `none`: it has sent one. A message from another caller doesn't count,
// because the bug flow may skip it.
export type ClearAction = 'close' | 'tell' | 'none';

// An attempt shows in the history once it settles, and in the wanted runs as `going` while it runs.
// A run that a worker returned before it started shows in neither.
export function pickClearAction(progress: ItemProgress): ClearAction {
  const hasStarted =
    progress.entries.some((entry) => entry.kind === 'attempt') ||
    progress.wanted.some((run) => run.state !== 'wanted');

  if (!hasStarted) {
    return 'close';
  }

  const isTold = progress.entries.some(
    (entry) =>
      entry.kind === 'message' &&
      entry.name === alertClearedMessage &&
      entry.by === alertFeedCaller,
  );

  return isTold ? 'none' : 'tell';
}
