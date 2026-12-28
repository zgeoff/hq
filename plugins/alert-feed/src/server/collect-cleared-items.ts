import { alertKey } from '../alert-key.ts';
import type { AlertEpisode } from '../types.ts';

export interface ClearedItem extends AlertEpisode {
  readonly item: string;
}

// The live items the alert source filed whose alert no longer fires. A live key that names no
// alert episode is no alert's.
export function collectClearedItems(
  liveItems: readonly string[],
  firingKeys: ReadonlySet<string>,
): ClearedItem[] {
  return liveItems
    .filter((item) => !firingKeys.has(item))
    .flatMap((item) => {
      const episode = alertKey.parse(item);

      return episode === null ? [] : [{ item, ...episode }];
    });
}
