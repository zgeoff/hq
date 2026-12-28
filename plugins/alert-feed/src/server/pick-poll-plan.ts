import { alertKey } from '../alert-key.ts';
import { collectDueAlerts } from './collect-due-alerts.ts';
import type { GrafanaAlerts } from './read-grafana-alerts.ts';
import type { AlertFiringPayload } from './types.ts';

export interface PollPlan {
  // how many agent alerts fire, held and unfileable ones too
  readonly firing: number;

  // the alerts to deliver, which have fired long enough
  readonly due: readonly AlertFiringPayload[];

  // a line for each alert the feed can't file
  readonly skipLines: readonly string[];

  // the keys of the alerts that still fire, so the feed ends or tells each other alert item; or why
  // no item reads as cleared this read
  readonly clears:
    | { readonly kind: 'act'; readonly firingKeys: ReadonlySet<string> }
    | { readonly kind: 'hold'; readonly reason: string };
}

// What one read of Grafana does. An alert with no key could be any item's, so while one fires, no
// item reads as cleared; the alerts that can be filed are still delivered.
export function pickPollPlan(read: GrafanaAlerts, nowMs: number): PollPlan {
  const keyless = read.skipped.find((skipped) => skipped.key === null);

  return {
    firing: read.alerts.length + read.skipped.length + read.held.length,
    due: collectDueAlerts(read.alerts, nowMs),
    skipLines: read.skipped.map(
      (skipped) => `alert feed: can't file ${skipped.key ?? 'an alert'}: ${skipped.reason}`,
    ),
    clears:
      keyless === undefined
        ? {
            kind: 'act',
            firingKeys: new Set([
              ...read.alerts.map((alert) => alertKey.build(alert)),
              ...read.skipped.map((skipped) => skipped.key).filter((key) => key !== null),
              ...read.held,
            ]),
          }
        : { kind: 'hold', reason: `an alert fires with no key: ${keyless.reason}` },
  };
}
