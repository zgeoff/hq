import type { Clock } from '@zgeoff/std';
import type { z } from 'zod';
import type { alertFiring } from '../alert-firing.ts';
import type { AlertEpisode } from '../types.ts';

export interface AlertFeedConfig {
  readonly grafana: {
    // Grafana's root URL, such as `https://grafana.example.test`
    readonly url: string;

    // a Viewer service account token
    readonly token: string;

    // the UID of the Prometheus datasource that scrapes Grafana, which the monthly review reads
    // Grafana's sent-notification counter from; `prometheus`, kube-prometheus-stack's, when unset
    readonly prometheusUID?: string;
  };
  readonly boxxy: {
    // the boxxy server's origin, which serves `/rpc`
    readonly url: string;

    // a token whose caller may call item.list, item.why, history.pull, item.close and item.send
    readonly token: string;
  };

  // the request function the feed reads Grafana and calls boxxy with, such as the global `fetch`
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

export type AlertFiringPayload = z.output<(typeof alertFiring)['payload']>;

// Each rule's annotations as its author wrote them, by UID, or null when the lookup failed.
export type RuleTemplates = ReadonlyMap<string, Readonly<Record<string, string>> | null>;

export interface AlertAbsence {
  readonly firstMissingAtMs: number;
  readonly elapsedMs: number;
}

export interface ClearWait {
  readonly readAtMs: number | null;
  readonly missing: ReadonlyMap<string, AlertAbsence>;
}

export interface ClearedItem extends AlertEpisode {
  readonly item: string;
}

export interface DueClear extends ClearedItem {
  readonly firstMissingAtMs: number;
}

export interface ReviewMonth {
  // YYYY-MM
  readonly month: string;
  readonly fromMs: number;
  readonly toMs: number;
}

// one state change of Grafana's state history; `time` is epoch milliseconds
export interface StateChange {
  readonly alertName: string;
  readonly newState: string;
  readonly prevState: string;
  readonly time: number;
}

export interface RuleGroup {
  readonly folder: string;
  readonly rules: readonly {
    readonly name: string;
    readonly labels: Readonly<Record<string, string>>;
  }[];
}

export interface SilenceMatcher {
  readonly name: string;
  readonly value: string;
  readonly isRegex: boolean;
  readonly isEqual: boolean;
}

export interface Silence {
  readonly matchers: readonly SilenceMatcher[];
  readonly comment: string;
  readonly createdBy: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

// The reads the monthly review makes of Grafana. Each rejects with an error that names its endpoint.
export interface GrafanaMonthReader {
  // `cut` is true when the history held as many changes as one read takes
  readonly readStateHistory: (
    month: ReviewMonth,
    signal: AbortSignal,
  ) => Promise<{ readonly changes: readonly StateChange[]; readonly cut: boolean }>;
  readonly readRuleGroups: (signal: AbortSignal) => Promise<readonly RuleGroup[]>;
  readonly readSilences: (signal: AbortSignal) => Promise<readonly Silence[]>;

  // the posts sent to the backup channel in the month, or null when Prometheus holds no counter
  readonly readBackupPosts: (month: ReviewMonth, signal: AbortSignal) => Promise<number | null>;
}
