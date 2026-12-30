import { collectClearedItems } from './collect-cleared-items.ts';
import type { AlertAbsence, ClearWait, DueClear } from './types.ts';

const clearWaitMs = 300_000;

export function collectDueClears(
  previous: ClearWait,
  liveItems: readonly string[] | null,
  firingKeys: ReadonlySet<string>,
  readAtMs: number | null,
): { readonly wait: ClearWait; readonly due: readonly DueClear[] } {
  const missingItems = collectClearedItems(liveItems ?? [...previous.missing.keys()], firingKeys);

  const missing = new Map<string, AlertAbsence>();

  const due: DueClear[] = [];

  const elapsedMs =
    readAtMs === null || previous.readAtMs === null ? 0 : readAtMs - previous.readAtMs;

  for (const item of missingItems) {
    const absence = previous.missing.get(item.item);

    if (readAtMs === null) {
      if (absence !== undefined) {
        missing.set(item.item, absence);
      }

      continue;
    }

    const firstMissingAtMs = absence?.firstMissingAtMs ?? readAtMs;
    const missingForMs = absence === undefined ? 0 : absence.elapsedMs + elapsedMs;

    missing.set(item.item, { firstMissingAtMs, elapsedMs: missingForMs });

    if (missingForMs >= clearWaitMs) {
      due.push({ ...item, firstMissingAtMs });
    }
  }

  return { wait: { readAtMs, missing }, due };
}
