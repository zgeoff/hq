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
