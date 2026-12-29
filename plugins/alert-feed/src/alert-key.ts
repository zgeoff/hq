import type { AlertEpisode } from './types.ts';

const keyStart = 'alert';

// An episode's item key is `alert/<alertname>/<fingerprint>/<startsAt>`, with the name URI-encoded,
// because a rule's title may hold a `/`. The source and the feed both build and read keys here.
export const alertKey = {
  build: (episode: AlertEpisode): string =>
    `${alertKey.instancePrefix(episode)}${episode.startsAt}`,

  // the start of the key of every item of one alert name
  namePrefix: (alertname: string): string => `${keyStart}/${encodeURIComponent(alertname)}/`,

  // the start of the key of every item of one alert instance
  instancePrefix: (instance: Pick<AlertEpisode, 'alertname' | 'fingerprint'>): string =>
    `${alertKey.namePrefix(instance.alertname)}${instance.fingerprint}/`,

  // the episode a key names, or null for a key of any other shape
  parse: (key: string): AlertEpisode | null => {
    const parts = key.split('/');
    const [start, encodedName, fingerprint, startsAt] = parts;

    if (
      parts.length !== 4 ||
      start !== keyStart ||
      encodedName === undefined ||
      encodedName === '' ||
      fingerprint === undefined ||
      fingerprint === '' ||
      startsAt === undefined ||
      Number.isNaN(Date.parse(startsAt))
    ) {
      return null;
    }

    const alertname = decodeAlertName(encodedName);

    return alertname === null ? null : { alertname, fingerprint, startsAt };
  },
};

// the alert name a key holds URI-encoded, or null for a part that isn't valid URI encoding
function decodeAlertName(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}
