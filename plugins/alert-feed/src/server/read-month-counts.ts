import { toSettledResult } from '@zgeoff/std';
import type { z } from 'zod';
import { alertKey } from '../alert-key.ts';
import type { monthlyReview } from '../monthly-review.ts';
import type { BoxxyItems, ListedItem } from './create-boxxy-items.ts';
import type {
  GrafanaMonthReader,
  ReviewMonth,
  RuleGroup,
  Silence,
  SilenceMatcher,
  StateChange,
} from './types.ts';

type MonthlyReviewPayload = z.input<(typeof monthlyReview)['payload']>;

export type MonthCounts =
  | { readonly kind: 'read'; readonly payload: MonthlyReviewPayload }
  | { readonly kind: 'failed'; readonly reason: string };

// Reads each count of the month from its one place: Grafana's state history, rule list, silences
// and sent-notification counter, and boxxy's bugs. Any read that fails fails the whole count.
export async function readMonthCounts(
  grafana: GrafanaMonthReader,
  boxxy: BoxxyItems,
  month: ReviewMonth,
  signal: AbortSignal,
): Promise<MonthCounts> {
  const read = await toSettledResult(
    Promise.all([
      grafana.readStateHistory(month, signal),
      grafana.readRuleGroups(signal),
      grafana.readSilences(signal),
      grafana.readBackupPosts(month, signal),
      boxxy.listAll(),
    ]),
  );

  if (read.status === 'rejected') {
    return { kind: 'failed', reason: describeError(read.reason) };
  }

  const [history, groups, silences, backupPosts, items] = read.value;

  if (items.kind !== 'done') {
    const reason = items.kind === 'failed' ? items.reason : 'the item list ended';

    return { kind: 'failed', reason: `boxxy: ${reason}` };
  }

  const rulesByName = indexRules(groups);
  const named = history.changes.filter((change) => change.alertName !== '');

  const starts = named.filter(
    (change) => isAlerting(change.newState) && !isAlerting(change.prevState),
  );

  // every change from a firing state, which shows the rule fired in the month, even from an earlier one
  const carried = named.filter((change) => isAlerting(change.prevState));
  const fired = countFiredRules(starts, carried, rulesByName);

  return {
    kind: 'read',
    payload: {
      month: month.month,
      from: new Date(month.fromMs).toISOString(),
      to: new Date(month.toMs).toISOString(),
      rules: fired,
      historyCut: history.cut,
      items: countAlertItems(items.value, month, fired),
      silences: collectMonthSilences(silences, month),
      episodes: collectStuEpisodes(starts, rulesByName),
      backupPosts,
    },
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface RuleHome {
  readonly folder: string;
  readonly acts: string | null;
}

function indexRules(groups: readonly RuleGroup[]): ReadonlyMap<string, RuleHome> {
  const homes = new Map<string, RuleHome>();

  for (const group of groups) {
    for (const rule of group.rules) {
      homes.set(rule.name, { folder: group.folder, acts: rule.labels['acts'] ?? null });
    }
  }

  return homes;
}

// Grafana writes a state such as `Alerting` or `Alerting (Error)` for a firing alert, and
// `Recovering` for one that still fires while it waits to clear.
function isAlerting(state: string): boolean {
  return state.startsWith('Alerting') || state.startsWith('Recovering');
}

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

function collectMonthSilences(silences: readonly Silence[], month: ReviewMonth) {
  const inMonth = silences.filter(
    (entry) => Date.parse(entry.startsAt) < month.toMs && Date.parse(entry.endsAt) > month.fromMs,
  );

  const formatted = inMonth
    .map((entry) => ({
      matchers: entry.matchers.map((one) => formatMatcher(one)).join(', '),
      reason: entry.comment,
      createdBy: entry.createdBy,
      startsAt: entry.startsAt,
      endsAt: entry.endsAt,
    }))
    .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));

  // a silence renews an earlier one with the same matchers that Grafana still holds
  return formatted.map((entry, index) => ({
    matchers: entry.matchers,
    reason: entry.reason,
    createdBy: entry.createdBy,
    startsAt: entry.startsAt,
    endsAt: entry.endsAt,
    renewed: formatted.slice(0, index).some((earlier) => earlier.matchers === entry.matchers),
  }));
}

function formatMatcher(entry: SilenceMatcher): string {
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
