import { Collection } from '@msw/data';
import { HttpResponse, http } from 'msw';
import { z } from 'zod';

export const grafanaURL = 'https://grafana.example.test';

// One alert as Grafana's Alertmanager v2 alert list returns it, with the fields the feed reads.
const grafanaAlert = z.object({
  labels: z.record(z.string(), z.string()).default({}),
  annotations: z.record(z.string(), z.string()).default({}),
  fingerprint: z.string().min(1),

  // any text, so a test can seed a start that is no time
  startsAt: z.string(),
  silenced: z.boolean().default(false),
  inhibited: z.boolean().default(false),
});

export type FakeGrafanaAlert = z.input<typeof grafanaAlert>;

type StoredGrafanaAlert = z.output<typeof grafanaAlert>;

const tokens = new Set<string>();

// the firing alerts, one per fingerprint
const alerts = new Collection({ schema: grafanaAlert });

// a call the stand-in makes as it answers each read, as another writer would act mid-read
const readHooks: (() => Promise<void>)[] = [];
const failures: number[] = [];
let readCount = 0;

// A small Grafana that serves its Alertmanager v2 alert list, as Grafana 13.2.3 does: it honours
// `active`, `silenced`, `inhibited` and a `filter` of `label="value"` matchers, and answers 401 to a
// token no test seeded.
export const grafanaHandlers = [
  http.get(`${grafanaURL}/api/alertmanager/grafana/api/v2/alerts`, async (info) => {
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

    // the list is the alerts as they were when the read began, as Grafana's snapshot is
    const snapshot = [...alerts.all()];

    for (const hook of readHooks) {
      await hook();
    }

    const matchers = params.getAll('filter').map((filter) => parseMatcher(filter));

    // as in Alertmanager, each of the three flags lists its own kind of alert, and is on by default
    const isListed = (alert: StoredGrafanaAlert): boolean =>
      alert.silenced || alert.inhibited
        ? (alert.silenced && params.get('silenced') !== 'false') ||
          (alert.inhibited && params.get('inhibited') !== 'false')
        : params.get('active') !== 'false';

    const listed = snapshot.filter(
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

  readHooks.length = 0;
  failures.length = 0;
  readCount = 0;
}

export function seedGrafanaToken(token: string): void {
  tokens.add(token);
}

// Seeds a firing alert, or replaces the one with the same fingerprint.
export async function seedGrafanaAlert(alert: FakeGrafanaAlert): Promise<void> {
  alerts.delete((query) => query.where({ fingerprint: alert.fingerprint }));

  await alerts.create(alert);
}

// Ends the alert, so the list no longer holds it.
export function clearGrafanaAlert(fingerprint: string): void {
  alerts.delete((query) => query.where({ fingerprint }));
}

// Runs the call on every later read, after the stand-in takes the read's snapshot.
export function hookGrafanaRead(hook: () => Promise<void>): void {
  readHooks.push(hook);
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

function toGrafanaAlert(alert: StoredGrafanaAlert) {
  const ruleUID = alert.labels['alertname']?.toLowerCase() ?? 'rule';

  return {
    annotations: { __orgId__: '1', ...alert.annotations },
    endsAt: alert.startsAt,
    fingerprint: alert.fingerprint,
    receivers: [{ name: 'empty' }],
    startsAt: alert.startsAt,
    status: {
      inhibitedBy: alert.inhibited ? ['inhibition'] : [],
      silencedBy: alert.silenced ? ['silence'] : [],
      state: alert.silenced || alert.inhibited ? 'suppressed' : 'active',
    },
    updatedAt: alert.startsAt,
    generatorURL: `${grafanaURL}/alerting/grafana/${ruleUID}/view`,
    labels: { __alert_rule_uid__: ruleUID, grafana_folder: 'cluster', ...alert.labels },
  };
}
