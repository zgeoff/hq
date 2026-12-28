import { defineSource } from '@boxxy/kit';
import { alertFiring, buildAlertKey, buildAlertNamePrefix } from '@zgeoff/boxxy-alert-feed';
import { renderAlertBody } from './render-alert-body.ts';

// how many open items one alert name may hold, so a rule that fires on noise spends few runs
const openItemsPerAlertName = 3;

// The agent in an imp can't read Grafana, so its item ends once the fix lands, and the stu
// watcher's backstop reports an alert that still fires.
const alertAcceptance =
  "The cause of the alert is fixed in a merged pull request, which the repo's main run deploys.";

// Files one bug for each episode of a firing `agent` alert: an alert instance under Grafana's
// fingerprint, from the start the alert fired with. It files nothing for an instance while a bug of
// it is open, and nothing for an alert name while 3 of its bugs are open.
export const alertFiringSource = defineSource({
  name: 'alert-firing',
  on: alertFiring,
  file: (fired) => {
    const payload = fired.payload;
    const namePrefix = buildAlertNamePrefix(payload.alertname);
    const instancePrefix = `${namePrefix}${payload.fingerprint}/`;
    const openOfName = fired.live.filter((key) => key.startsWith(namePrefix));

    if (
      openOfName.length >= openItemsPerAlertName ||
      openOfName.some((key) => key.startsWith(instancePrefix))
    ) {
      return [];
    }

    return [
      {
        key: buildAlertKey(payload),
        type: 'bug',
        title: `${payload.alertname}: ${payload.summary}`,
        body: renderAlertBody(payload),
        fields: { repo: payload.repo, acceptance: [alertAcceptance], alert: payload.alertname },
      },
    ];
  },
});
