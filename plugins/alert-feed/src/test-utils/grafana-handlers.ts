import { Collection } from '@msw/data';
import { HttpResponse, http } from 'msw';
import { z } from 'zod';

export const grafanaURL = 'https://grafana.example.test';

// One alert as Grafana's Alertmanager v2 alert list returns it, with the fields the feed reads.
const grafanaAlert = z.object({
  labels: z.record(z.string(), z.string()).default({}),

  // the rule's annotations as its author wrote them
  annotations: z.record(z.string(), z.string()).default({}),

  // the annotations as Grafana rendered them for this alert, or the rule's when null
  renderedAnnotations: z.record(z.string(), z.string()).nullable().default(null),
  fingerprint: z.string().min(1),

  // any text, so a test can seed a start that is no time
  startsAt: z.string(),
  silenced: z.boolean().default(false),
  inhibited: z.boolean().default(false),
});

export type FakeGrafanaAlert = z.input<typeof grafanaAlert>;

type StoredGrafanaAlert = z.output<typeof grafanaAlert>;

// one state change in Grafana's state history, as its annotations API returns it
const stateChange = z.object({
  alertName: z.string(),
  newState: z.string(),
  prevState: z.string(),

  // epoch milliseconds
  time: z.number(),
});

export type FakeStateChange = z.input<typeof stateChange>;

// a rule as Grafana's Prometheus-compatible rule list returns it, in its folder
const listedRule = z.object({
  name: z.string(),
  folder: z.string(),
  labels: z.record(z.string(), z.string()).default({}),
});

export type FakeListedRule = z.input<typeof listedRule>;

const silenceMatcher = z.object({
  name: z.string(),
  value: z.string(),
  isRegex: z.boolean(),
  isEqual: z.boolean(),
});

const silence = z.object({
  matchers: z.array(silenceMatcher),
  comment: z.string(),
  createdBy: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
});

export type FakeSilence = z.input<typeof silence>;

const tokens = new Set<string>();
const stateChanges = new Collection({ schema: stateChange });
const listedRules = new Collection({ schema: listedRule });
const silences = new Collection({ schema: silence });

// the posts the Prometheus stand-in answers for the backup channel, no counter, or a status to fail
// with
let backupPosts:
  | { readonly kind: 'posts'; readonly count: number }
  | { readonly kind: 'none' }
  | { readonly kind: 'fail'; readonly status: number } = { kind: 'posts', count: 0 };

// each query the Prometheus stand-in took, with the datasource it named
const backupQueries: { readonly uid: string; readonly time: string; readonly query: string }[] = [];

// the firing alerts, one per fingerprint
const alerts = new Collection({ schema: grafanaAlert });

// a call the stand-in makes as it answers each read, as another writer would act mid-read
const readHooks: (() => Promise<void>)[] = [];
const failures: number[] = [];
let readCount = 0;

// A small Grafana that serves its Alertmanager v2 alert list and its ruler API's rules, as Grafana
// 13.2.3 does: the list honours `active`, `silenced`, `inhibited` and a `filter` of `label="value"`
// matchers, a rule's annotations are its seeded ones, and both answer 401 to a token no test seeded.
export const grafanaHandlers = [
  http.get(`${grafanaURL}/api/annotations`, (info) => {
    const refused = refuseUnseededToken(info.request);

    if (refused !== null) {
      return refused;
    }

    const params = new URL(info.request.url).searchParams;

    const fromMs = Number(params.get('from') ?? '0');
    const toMs = Number(params.get('to') ?? String(Number.MAX_SAFE_INTEGER));
    const limit = Number(params.get('limit') ?? '100');

    // newest first, as Grafana lists them
    const listed = stateChanges
      .all()
      .filter(
        (change) => params.get('type') === 'alert' && change.time >= fromMs && change.time <= toMs,
      )
      .toSorted((left, right) => right.time - left.time)
      .slice(0, limit)
      .map((change, index) => ({
        id: index + 1,
        alertId: 0,
        text: '',
        alertName: change.alertName,
        newState: change.newState,
        prevState: change.prevState,
        time: change.time,
      }));

    return HttpResponse.json(listed);
  }),
  http.get(`${grafanaURL}/api/prometheus/grafana/api/v1/rules`, (info) => {
    const refused = refuseUnseededToken(info.request);

    if (refused !== null) {
      return refused;
    }

    const folders = [...new Set(listedRules.all().map((rule) => rule.folder))];

    return HttpResponse.json({
      status: 'success',
      data: {
        groups: folders.map((folder) => ({
          name: folder,
          file: folder,
          rules: listedRules
            .all()
            .filter((rule) => rule.folder === folder)
            .map((rule) => ({
              name: rule.name,
              labels: rule.labels,
              state: 'inactive',
              type: 'alerting',
            })),
        })),
      },
    });
  }),
  http.get(`${grafanaURL}/api/alertmanager/grafana/api/v2/silences`, (info) => {
    const refused = refuseUnseededToken(info.request);

    if (refused !== null) {
      return refused;
    }

    return HttpResponse.json(
      silences.all().map((stored, index) => ({
        id: `silence-${index + 1}`,
        status: { state: 'active' },
        updatedAt: stored.startsAt,
        matchers: stored.matchers,
        comment: stored.comment,
        createdBy: stored.createdBy,
        startsAt: stored.startsAt,
        endsAt: stored.endsAt,
      })),
    );
  }),
  http.get(`${grafanaURL}/api/datasources/proxy/uid/:uid/api/v1/query`, (info) => {
    const refused = refuseUnseededToken(info.request);

    if (refused !== null) {
      return refused;
    }

    const params = new URL(info.request.url).searchParams;

    const query = params.get('query') ?? '';

    backupQueries.push({ uid: String(info.params['uid']), time: params.get('time') ?? '', query });

    if (!query.includes('grafana_alerting_notifications_total{integration="discord"}')) {
      return HttpResponse.json(
        { status: 'error', error: 'the stand-in answers only the backup channel count' },
        { status: 400 },
      );
    }

    if (backupPosts.kind === 'fail') {
      return HttpResponse.json(
        { status: 'error', error: 'failed' },
        { status: backupPosts.status },
      );
    }

    const count = backupPosts.kind === 'posts' ? backupPosts.count : 0;
    const sample = { metric: {}, value: [Number(params.get('time') ?? '0'), String(count)] };

    return HttpResponse.json({
      status: 'success',
      data: { resultType: 'vector', result: backupPosts.kind === 'posts' ? [sample] : [] },
    });
  }),
  http.get(`${grafanaURL}/api/ruler/grafana/api/v1/rule/:uid`, (info) => {
    const token = info.request.headers.get('authorization')?.replace(/^Bearer /u, '');

    if (token === undefined || !tokens.has(token)) {
      return HttpResponse.json({ message: 'Invalid API key' }, { status: 401 });
    }

    const alert = alerts.all().find((stored) => getRuleUID(stored) === info.params['uid']);

    if (alert === undefined) {
      return HttpResponse.json({ message: 'rule not found' }, { status: 404 });
    }

    return HttpResponse.json({
      expr: '',
      for: '0s',
      labels: alert.labels,
      annotations: alert.annotations,
      grafana_alert: { title: alert.labels['alertname'] ?? '', uid: getRuleUID(alert) },
    });
  }),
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

// the 401 Grafana answers a token no test seeded, or null for a seeded one
function refuseUnseededToken(request: Request): Response | null {
  const token = request.headers.get('authorization')?.replace(/^Bearer /u, '');

  return token === undefined || !tokens.has(token)
    ? HttpResponse.json({ message: 'Invalid API key' }, { status: 401 })
    : null;
}

// the UID of the alert's rule, from its name
function getRuleUID(alert: StoredGrafanaAlert): string {
  return alert.labels['alertname']?.toLowerCase() ?? 'rule';
}

// Clears what the tests seeded, after each test.
export function resetGrafana(): void {
  backupQueries.length = 0;

  tokens.clear();
  alerts.clear();
  stateChanges.clear();
  listedRules.clear();
  silences.clear();

  backupPosts = { kind: 'posts', count: 0 };
  readHooks.length = 0;
  failures.length = 0;
  readCount = 0;
}

export function seedGrafanaToken(token: string): void {
  tokens.add(token);
}

// Seeds a state change in Grafana's state history.
export async function seedGrafanaStateChange(change: FakeStateChange): Promise<void> {
  await stateChanges.create(change);
}

// Seeds a rule in Grafana's rule list.
export async function seedGrafanaRule(rule: FakeListedRule): Promise<void> {
  await listedRules.create(rule);
}

// Seeds a silence, expired or in force.
export async function seedGrafanaSilence(seeded: FakeSilence): Promise<void> {
  await silences.create(seeded);
}

// Sets the count of posts to the backup channel that the Prometheus stand-in answers, null for no
// counter, or a status its answer fails with.
export function seedBackupPosts(answer: number | null | { readonly failWith: number }): void {
  if (answer === null) {
    backupPosts = { kind: 'none' };
  } else if (typeof answer === 'number') {
    backupPosts = { kind: 'posts', count: answer };
  } else {
    backupPosts = { kind: 'fail', status: answer.failWith };
  }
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
  const ruleUID = getRuleUID(alert);

  return {
    annotations: { __orgId__: '1', ...(alert.renderedAnnotations ?? alert.annotations) },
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

// The queries the Prometheus stand-in took, in turn.
export function listBackupPostQueries() {
  return backupQueries.map((entry) => ({ uid: entry.uid, time: entry.time, query: entry.query }));
}
