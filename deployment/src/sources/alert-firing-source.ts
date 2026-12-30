import { defineSource } from '@boxxy/kit';
import { alertFiring, alertKey } from '@zgeoff/boxxy-alert-feed';
import { renderAlertBody } from './render-alert-body.ts';

// how many open items one alert name may hold, so a rule that fires on noise spends few runs
const openItemsPerAlertName = 3;

// The build ends before its fix merges or deploys, so it proves neither. The item ends once the fix
// lands, and the stu watcher's backstop reports an alert that still fires.
const alertAcceptance =
  'The pull request fixes the cause of the alert, and shows the proof that it does.';

// Files one bug for each episode of a firing `agent` alert: an alert instance under Grafana's
// fingerprint, from the start the alert fired with. It files nothing for an instance while a bug of
// it is open, and nothing for an alert name while 3 of its bugs are open.
export const alertFiringSource = defineSource({
  name: 'alert-firing',
  on: alertFiring,
  file: (fired) => {
    const payload = fired.payload;
    const namePrefix = alertKey.namePrefix(payload.alertname);
    const instancePrefix = alertKey.instancePrefix(payload);
    const openOfName = fired.live.filter((key) => key.startsWith(namePrefix));

    if (
      openOfName.length >= openItemsPerAlertName ||
      openOfName.some((key) => key.startsWith(instancePrefix))
    ) {
      return [];
    }

    return [
      {
        key: alertKey.build(payload),
        type: 'bug',
        title: `${payload.alertname}: ${payload.summary}`,
        body: renderAlertBody(payload),
        fields: { repo: payload.repo, acceptance: [alertAcceptance], alert: payload.alertname },
      },
    ];
  },
});
