import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { alertKey } from '../alert-key.ts';
import type { monthlyReview } from '../monthly-review.ts';
import type { BoxxyItems, ListedItem } from './create-boxxy-items.ts';
import type { ReviewMonth } from './pick-review-month.ts';
import type { AlertFeedConfig } from './types.ts';
import { withDeadline } from './with-deadline.ts';

type MonthlyReviewPayload = z.input<(typeof monthlyReview)['payload']>;

export type MonthCounts =
  | { readonly kind: 'read'; readonly payload: MonthlyReviewPayload }
  | { readonly kind: 'failed'; readonly reason: string };

// the most state changes one read of Grafana's state history takes
const historyLimit = 10_000;

// one state change of Grafana's state history, in its annotations
const stateChange = z.object({
  alertName: z.string(),
  newState: z.string(),
  prevState: z.string(),
  time: z.number(),
});

const stateHistory = z.array(stateChange);

const listedRule = z.object({
  name: z.string(),
  labels: z.record(z.string(), z.string()).default({}),
});

// a rule group, whose `file` is its folder
const ruleGroup = z.object({ file: z.string(), rules: z.array(listedRule) });
const ruleList = z.object({ data: z.object({ groups: z.array(ruleGroup) }) });

const matcher = z.object({
  name: z.string(),
  value: z.string(),
  isRegex: z.boolean(),
  isEqual: z.boolean().default(true),
});

const silence = z.object({
  matchers: z.array(matcher),
  comment: z.string(),
  createdBy: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
});

const silenceList = z.array(silence);
const sample = z.object({ value: z.tuple([z.number(), z.string()]) });
const promVector = z.object({ data: z.object({ result: z.array(sample) }) });

// Reads each count of the month from its one place: Grafana's state history, rule list, silence API
// and sent-notification counter, and boxxy's bugs.
export async function readMonthCounts(
  config: AlertFeedConfig,
  boxxy: BoxxyItems,
  month: ReviewMonth,
  signal: AbortSignal,
): Promise<MonthCounts> {
  const historyPath = `/api/annotations?type=alert&from=${month.fromMs}&to=${month.toMs - 1}&limit=${historyLimit}`;
  const backupPostsPath = buildBackupPostsPath(config, month);

  const read = await toSettledResult(
    Promise.all([
      readGrafana(config, signal, historyPath, stateHistory),
      readGrafana(config, signal, '/api/prometheus/grafana/api/v1/rules', ruleList),
      readGrafana(config, signal, '/api/alertmanager/grafana/api/v2/silences', silenceList),
      readGrafana(config, signal, backupPostsPath, promVector),
      boxxy.listAll(),
    ]),
  );

  if (read.status === 'rejected') {
    return { kind: 'failed', reason: describeError(read.reason) };
  }

  const [history, rules, silences, posts, items] = read.value;

  if (items.kind !== 'done') {
    const reason = items.kind === 'failed' ? items.reason : 'the item list ended';

    return { kind: 'failed', reason: `boxxy: ${reason}` };
  }

  const rulesByName = indexRules(rules.data.groups);
  const named = history.filter((change) => change.alertName !== '');

  const starts = named.filter(
    (change) => isAlerting(change.newState) && !isAlerting(change.prevState),
  );

  // every change from a firing state, which shows the rule fired in the month, even from an earlier one
  const carried = named.filter((change) => isAlerting(change.prevState));
  const fired = countFiredRules(starts, carried, rulesByName);
  const [firstSample] = posts.data.result;

  return {
    kind: 'read',
    payload: {
      month: month.month,
      from: new Date(month.fromMs).toISOString(),
      to: new Date(month.toMs).toISOString(),
      rules: fired,
      historyCut: history.length >= historyLimit,
      items: countAlertItems(items.value, month, fired),
      silences: collectMonthSilences(silences, month),
      episodes: collectStuEpisodes(starts, rulesByName),
      backupPosts: firstSample === undefined ? null : Math.round(Number(firstSample.value[1])),
    },
  };
}

// the UID kube-prometheus-stack gives the Prometheus datasource it provisions in Grafana
const defaultPrometheusUID = 'prometheus';

// the posts sent to the backup channel in the month, less the ones that failed, at the month's end
function buildBackupPostsPath(config: AlertFeedConfig, month: ReviewMonth): string {
  const rangeSeconds = Math.round((month.toMs - month.fromMs) / 1000);

  const counter = (name: string) =>
    `(sum(increase(${name}{integration="discord"}[${rangeSeconds}s])) or vector(0))`;

  const sent = `sum(increase(grafana_alerting_notifications_total{integration="discord"}[${rangeSeconds}s]))`;
  const failed = counter('grafana_alerting_notifications_failed_total');

  const params = new URLSearchParams({
    query: `${sent} - ${failed}`,
    time: String(month.toMs / 1000),
  });

  const uid = encodeURIComponent(config.grafana.prometheusUID ?? defaultPrometheusUID);

  return `/api/datasources/proxy/uid/${uid}/api/v1/query?${params.toString()}`;
}

const readTimeoutMs = 30_000;

// One read of Grafana, parsed; a failed read rejects with what went wrong and where.
function readGrafana<Schema extends z.ZodType>(
  config: AlertFeedConfig,
  signal: AbortSignal,
  path: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const [where] = path.split('?');

  return withDeadline(config.clock, readTimeoutMs, signal, async (readSignal) => {
    const response = await config.fetch(`${config.grafana.url}${path}`, {
      headers: { authorization: `Bearer ${config.grafana.token}`, accept: 'application/json' },
      signal: readSignal,
    });

    if (!response.ok) {
      throw new Error(`Grafana answered ${response.status} for ${where}`);
    }

    const body: unknown = await response.json();

    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      throw new Error(`Grafana's answer for ${where} is not the shape the review reads`);
    }

    return parsed.data;
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface RuleHome {
  readonly folder: string;
  readonly acts: string | null;
}

function indexRules(groups: readonly z.output<typeof ruleGroup>[]): ReadonlyMap<string, RuleHome> {
  const homes = new Map<string, RuleHome>();

  for (const group of groups) {
    for (const rule of group.rules) {
      homes.set(rule.name, { folder: group.file, acts: rule.labels['acts'] ?? null });
    }
  }

  return homes;
}

// Grafana writes a state such as `Alerting` or `Alerting (Error)` for a firing alert, and
// `Recovering` for one that still fires while it waits to clear.
function isAlerting(state: string): boolean {
  return state.startsWith('Alerting') || state.startsWith('Recovering');
}

type StateChange = z.output<typeof stateChange>;

function countFiredRules(
  starts: readonly StateChange[],
  carried: readonly StateChange[],
  rulesByName: ReadonlyMap<string, RuleHome>,
) {
  const episodes = new Map<string, number>();

  for (const change of carried) {
    episodes.set(change.alertName, episodes.get(change.alertName) ?? 0);
  }

  for (const change of starts) {
    episodes.set(change.alertName, (episodes.get(change.alertName) ?? 0) + 1);
  }

  return [...episodes].toSorted(compareFirst).map(([alertname, count]) => {
    const home = rulesByName.get(alertname);

    return {
      alertname,
      folder: home?.folder ?? null,
      acts: home?.acts ?? null,
      episodes: count,
    };
  });
}

function compareFirst(left: readonly [string, unknown], right: readonly [string, unknown]): number {
  return left[0].localeCompare(right[0]);
}

function countAlertItems(
  items: readonly ListedItem[],
  month: ReviewMonth,
  fired: readonly { readonly alertname: string; readonly acts: string | null }[],
) {
  const counts = new Map<string, { filed: number; open: number }>();

  for (const rule of fired) {
    if (rule.acts === 'agent') {
      counts.set(rule.alertname, { filed: 0, open: 0 });
    }
  }

  for (const listed of items) {
    const episode = alertKey.parse(listed.item);
    const startsAtMs = episode === null ? Number.NaN : Date.parse(episode.startsAt);

    if (episode !== null && startsAtMs >= month.fromMs && startsAtMs < month.toMs) {
      const count = counts.get(episode.alertname) ?? { filed: 0, open: 0 };

      counts.set(episode.alertname, {
        filed: count.filed + 1,
        open: count.open + (listed.live ? 1 : 0),
      });
    }
  }

  return [...counts]
    .toSorted(compareFirst)
    .map(([alertname, count]) => ({ alertname, filed: count.filed, open: count.open }));
}

function collectMonthSilences(silences: readonly z.output<typeof silence>[], month: ReviewMonth) {
  const inMonth = silences.filter(
    (entry) => Date.parse(entry.startsAt) < month.toMs && Date.parse(entry.endsAt) > month.fromMs,
  );

  return inMonth
    .map((entry) => ({
      matchers: entry.matchers.map((one) => formatMatcher(one)).join(', '),
      reason: entry.comment,
      createdBy: entry.createdBy,
      startsAt: entry.startsAt,
      endsAt: entry.endsAt,
    }))
    .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));
}

function formatMatcher(entry: z.output<typeof matcher>): string {
  const op = entry.isRegex ? '=~' : '=';
  const negated = entry.isRegex ? '!~' : '!=';

  return `${entry.name}${entry.isEqual ? op : negated}${JSON.stringify(entry.value)}`;
}

function collectStuEpisodes(
  starts: readonly StateChange[],
  rulesByName: ReadonlyMap<string, RuleHome>,
) {
  const episodes = starts.flatMap((change) => {
    const reach = pickReach(rulesByName.get(change.alertName));

    const startsAt = new Date(change.time).toISOString();

    return reach === null ? [] : [{ alertname: change.alertName, reach, startsAt }];
  });

  return episodes.toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));
}

// how an episode of the rule reaches Stu, or null for a rule that reaches him only as an agent
// alert's backstop
function pickReach(home: RuleHome | undefined): 'owner' | 'alert-path' | null {
  if (home?.folder === 'alert-path') {
    return 'alert-path';
  }

  return home?.acts === 'owner' ? 'owner' : null;
}
