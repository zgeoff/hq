import { alertClearedMessage } from '../constants.ts';

// what the item's history and wanted runs say, in the fields the choice reads
export interface ItemProgress {
  readonly entries: readonly { readonly kind: string; readonly name?: unknown }[];
  readonly wanted: readonly { readonly state: string }[];
}

// `close`: no run of the item has started. `tell`: one has, and the item has had no alert-cleared
// message. `none`: it has had one.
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
    (entry) => entry.kind === 'message' && entry.name === alertClearedMessage,
  );

  return isTold ? 'none' : 'tell';
}
