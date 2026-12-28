import { buildAlertNamePrefix } from './build-alert-name-prefix.ts';

interface AlertEpisode {
  readonly alertname: string;
  readonly fingerprint: string;
  readonly startsAt: string;
}

// The key of the item for one alert instance and episode, `alert/<alertname>/<fingerprint>/<startsAt>`,
// with the name URI-encoded.
// The feed finds the items it acts on by this key, so the source files each item under it.
export function buildAlertKey(episode: AlertEpisode): string {
  return `${buildAlertNamePrefix(episode.alertname)}${episode.fingerprint}/${episode.startsAt}`;
}
