import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { parseGrafanaAlerts } from './parse-grafana-alerts.ts';
import type { ParsedAlertList, RuleTemplates } from './parse-grafana-alerts.ts';
import type { AlertFeedConfig } from './types.ts';
import { withDeadline } from './with-deadline.ts';

const readTimeoutMs = 30_000;

export type GrafanaAlerts = Extract<ParsedAlertList, { readonly kind: 'parsed' }>;

export type GrafanaRead = GrafanaAlerts | { readonly kind: 'unreachable'; readonly reason: string };

// Reads Grafana's alert list once.
export async function readGrafanaAlerts(
  config: AlertFeedConfig,
  signal: AbortSignal,
): Promise<GrafanaRead> {
  const body = await toSettledResult(
    withDeadline(config.clock, readTimeoutMs, signal, (readSignal) =>
      readAlertList(config, readSignal),
    ),
  );

  if (body.status === 'rejected') {
    return { kind: 'unreachable', reason: describeError(body.reason) };
  }

  const answer = body.value;

  if (answer.kind === 'status') {
    return { kind: 'unreachable', reason: `Grafana answered ${answer.status}` };
  }

  if (answer.kind === 'not-json') {
    return { kind: 'unreachable', reason: `Grafana's answer is not JSON: ${answer.reason}` };
  }

  const ruleTemplates = await readRuleTemplates(config, collectRuleUIDs(answer.body), signal);

  const parsed = parseGrafanaAlerts(answer.body, ruleTemplates);

  return parsed.kind === 'parsed'
    ? parsed
    : { kind: 'unreachable', reason: "Grafana's answer is not a list of alerts" };
}

type AlertListAnswer =
  | { readonly kind: 'body'; readonly body: unknown }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'not-json'; readonly reason: string };

// The firing `acts="agent"` alerts, silenced and inhibited ones too, so a silence never reads as a
// clear: each of those carries the state `suppressed`.
const alertListPath =
  '/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=true&inhibited=true&filter=acts%3D%22agent%22';

// the answer's JSON, under the same deadline as the request, so a stalled body times out too
async function readAlertList(
  config: AlertFeedConfig,
  signal: AbortSignal,
): Promise<AlertListAnswer> {
  const response = await config.fetch(`${config.grafana.url}${alertListPath}`, {
    headers: { authorization: `Bearer ${config.grafana.token}`, accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    return { kind: 'status', status: response.status };
  }

  const json = await toSettledResult(response.json());

  if (json.status === 'rejected') {
    return { kind: 'not-json', reason: describeError(json.reason) };
  }

  return { kind: 'body', body: json.value };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// a rule as Grafana's ruler API returns it, with its annotations as written
const rulerRule = z.object({ annotations: z.record(z.string(), z.string()).default({}) });

// Reads each rule's annotations, as its author wrote them. A rule the feed can't read is left out,
// so its alerts are skipped and their items stay open.
async function readRuleTemplates(
  config: AlertFeedConfig,
  uids: readonly string[],
  signal: AbortSignal,
): Promise<RuleTemplates> {
  const read = await Promise.all(
    uids.map(async (uid) => {
      const answered = await toSettledResult(
        withDeadline(config.clock, readTimeoutMs, signal, async (readSignal) => {
          const response = await config.fetch(
            `${config.grafana.url}/api/ruler/grafana/api/v1/rule/${encodeURIComponent(uid)}`,
            {
              headers: {
                authorization: `Bearer ${config.grafana.token}`,
                accept: 'application/json',
              },
              signal: readSignal,
            },
          );

          if (!response.ok) {
            return null;
          }

          const body: unknown = await response.json();

          return rulerRule.safeParse(body);
        }),
      );

      const rule = answered.status === 'fulfilled' ? answered.value : null;

      return rule?.success === true ? [[uid, rule.data.annotations] as const] : [];
    }),
  );

  return new Map(read.flat());
}

const alertLabels = z.object({ labels: z.record(z.string(), z.string()) });

// the UID of each rule an alert in the list comes from
function collectRuleUIDs(body: unknown): string[] {
  if (!Array.isArray(body)) {
    return [];
  }

  const uids = body.flatMap((row: unknown) => {
    const ruled = alertLabels.safeParse(row);
    const ruleUID = ruled.success ? ruled.data.labels['__alert_rule_uid__'] : undefined;

    return ruleUID === undefined || ruleUID === '' ? [] : [ruleUID];
  });

  return [...new Set(uids)];
}
