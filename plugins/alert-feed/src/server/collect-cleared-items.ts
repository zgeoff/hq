export interface ClearedItem {
  readonly item: string;
  readonly alertname: string;
  readonly fingerprint: string;
  readonly startsAt: string;
}

// The live items the alert source filed whose alert no longer fires. A key is
// `alert/<alertname>/<fingerprint>/<startsAt>`, with the name URI-encoded; a live key of any other
// shape is no alert's.
export function collectClearedItems(
  liveItems: readonly string[],
  firingKeys: ReadonlySet<string>,
): ClearedItem[] {
  return liveItems
    .filter((item) => !firingKeys.has(item))
    .map((item) => parseAlertItem(item))
    .filter((cleared) => cleared !== null);
}

function parseAlertItem(item: string): ClearedItem | null {
  const parts = item.split('/');
  const [prefix, alertname, fingerprint, startsAt] = parts;

  if (
    parts.length !== 4 ||
    prefix !== 'alert' ||
    alertname === undefined ||
    alertname === '' ||
    fingerprint === undefined ||
    fingerprint === '' ||
    startsAt === undefined ||
    startsAt === ''
  ) {
    return null;
  }

  const decoded = decodeAlertName(alertname);

  if (decoded === null || Number.isNaN(Date.parse(startsAt))) {
    return null;
  }

  return { item, alertname: decoded, fingerprint, startsAt };
}

// the alert name a key holds URI-encoded, or null for a part that isn't valid URI encoding
function decodeAlertName(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}
