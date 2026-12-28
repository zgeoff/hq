import { HttpResponse, http } from 'msw';

export const grafanaURL = 'https://grafana.example.test';

// One alert as Grafana's Alertmanager v2 alert list returns it, with the fields the feed reads.
export interface FakeGrafanaAlert {
  readonly labels: Readonly<Record<string, string>>;
  readonly annotations: Readonly<Record<string, string>>;
  readonly fingerprint: string;
  readonly startsAt: string;
  readonly silenced?: boolean;
  readonly inhibited?: boolean;
}

const tokens = new Set<string>();
const alerts = new Map<string, FakeGrafanaAlert>();

const failures: number[] = [];
let readCount = 0;

// A small Grafana that serves its Alertmanager v2 alert list, as Grafana 13.2.3 does: it honours
// `active`, `silenced`, `inhibited` and a `filter` of `label="value"` matchers, and answers 401 to a
// token no test seeded.
export const grafanaHandlers = [
  http.get(`${grafanaURL}/api/alertmanager/grafana/api/v2/alerts`, (info) => {
    const request = info.request;
    const token = request.headers.get('authorization')?.replace(/^Bearer /u, '');

    if (token === undefined || !tokens.has(token)) {
      return HttpResponse.json({ message: 'Invalid API key' }, { status: 401 });
    }

    readCount += 1;

    const failure = failures.shift();

    if (failure !== undefined) {
      return HttpResponse.json({ message: 'failed' }, { status: failure });
    }

    const params = new URL(request.url).searchParams;

    const matchers = params.getAll('filter').map((filter) => parseMatcher(filter));

    // as in Alertmanager, each of the three flags lists its own kind of alert, and is on by default
    const isListed = (alert: FakeGrafanaAlert): boolean =>
      alert.silenced === true || alert.inhibited === true
        ? (alert.silenced === true && params.get('silenced') !== 'false') ||
          (alert.inhibited === true && params.get('inhibited') !== 'false')
        : params.get('active') !== 'false';

    const listed = [...alerts.values()].filter(
      (alert) =>
        isListed(alert) &&
        matchers.every((matcher) => alert.labels[matcher.name] === matcher.value),
    );

    return HttpResponse.json(listed.map((alert) => toGrafanaAlert(alert)));
  }),
];

// Clears what the tests seeded, after each test.
export function resetGrafana(): void {
  tokens.clear();
  alerts.clear();

  failures.length = 0;
  readCount = 0;
}

export function seedGrafanaToken(token: string): void {
  tokens.add(token);
}

// Seeds a firing alert, or replaces the one with the same fingerprint.
export function seedGrafanaAlert(alert: FakeGrafanaAlert): void {
  alerts.set(alert.fingerprint, alert);
}

// Ends the alert, so the list no longer holds it.
export function clearGrafanaAlert(fingerprint: string): void {
  alerts.delete(fingerprint);
}

// Makes the next read of the alert list answer the status.
export function failGrafanaRead(status: number): void {
  failures.push(status);
}

// How many reads of the alert list a seeded token made.
export function countGrafanaReads(): number {
  return readCount;
}

interface Matcher {
  readonly name: string;
  readonly value: string;
}

function parseMatcher(filter: string): Matcher {
  const matched = /^(?<name>[A-Za-z_]\w*)="(?<value>[^"]*)"$/u.exec(filter);

  if (matched?.groups?.['name'] === undefined || matched.groups['value'] === undefined) {
    throw new Error(`the stand-in takes only label="value" filters, got ${filter}`);
  }

  return { name: matched.groups['name'], value: matched.groups['value'] };
}

function toGrafanaAlert(alert: FakeGrafanaAlert) {
  const ruleUID = alert.labels['alertname']?.toLowerCase() ?? 'rule';

  return {
    annotations: { __orgId__: '1', ...alert.annotations },
    endsAt: alert.startsAt,
    fingerprint: alert.fingerprint,
    receivers: [{ name: 'empty' }],
    startsAt: alert.startsAt,
    status: {
      inhibitedBy: alert.inhibited === true ? ['inhibition'] : [],
      silencedBy: alert.silenced === true ? ['silence'] : [],
      state: alert.silenced === true || alert.inhibited === true ? 'suppressed' : 'active',
    },
    updatedAt: alert.startsAt,
    generatorURL: `${grafanaURL}/alerting/grafana/${ruleUID}/view`,
    labels: { __alert_rule_uid__: ruleUID, grafana_folder: 'cluster', ...alert.labels },
  };
}
