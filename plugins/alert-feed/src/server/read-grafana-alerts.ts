import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { parseGrafanaAlerts } from './parse-grafana-alerts.ts';
import type { ParsedAlertList } from './parse-grafana-alerts.ts';
import type { AlertFeedConfig, RuleTemplates } from './types.ts';
import { withDeadline } from './with-deadline.ts';

const readTimeoutMs = 30_000;

export type GrafanaAlerts = Extract<ParsedAlertList, { readonly kind: 'parsed' }>;

type RuleLookups =
  | { readonly kind: 'none' }
  | { readonly kind: 'done' }
  | { readonly kind: 'failed'; readonly reason: string };

export type GrafanaRead =
  | (GrafanaAlerts & { readonly rules: RuleLookups })
  | { readonly kind: 'unreachable'; readonly reason: string };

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

  const rules = await readRuleTemplates(config, collectRuleUIDs(answer.body), signal);

  const parsed = parseGrafanaAlerts(answer.body, rules.templates);

  return parsed.kind === 'parsed'
    ? { ...parsed, rules: rules.lookups }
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

// a rule as Grafana's ruler API returns it, with its annotations as written; an error body that a
// proxy sends with a 200 has no `grafana_alert`
const rulerRule = z.object({
  annotations: z.record(z.string(), z.string()).default({}),
  grafana_alert: z.object({ uid: z.string() }),
});

interface RuleRead {
  readonly templates: RuleTemplates;
  readonly lookups: RuleLookups;
}

async function readRuleTemplates(
  config: AlertFeedConfig,
  uids: readonly string[],
  signal: AbortSignal,
): Promise<RuleRead> {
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

          if (response.status === 404) {
            return { kind: 'deleted' } as const;
          }

          if (!response.ok) {
            return { kind: 'failed', reason: `Grafana answered ${response.status}` } as const;
          }

          const body: unknown = await response.json();

          const rule = rulerRule.safeParse(body);

          return rule.success
            ? ({ kind: 'read', annotations: rule.data.annotations } as const)
            : ({ kind: 'failed', reason: "Grafana's answer is not a rule" } as const);
        }),
      );

      const rule =
        answered.status === 'fulfilled'
          ? answered.value
          : ({ kind: 'failed', reason: describeError(answered.reason) } as const);

      return { uid, rule };
    }),
  );

  const templates = new Map<string, Readonly<Record<string, string>> | null>();

  let failure: string | null = null;

  for (const entry of read) {
    const rule = entry.rule;

    if (rule.kind === 'read') {
      templates.set(entry.uid, rule.annotations);
    }

    if (rule.kind === 'failed') {
      templates.set(entry.uid, null);

      failure ??= `rule ${entry.uid}: ${rule.reason}`;
    }
  }

  const lookups: RuleLookups =
    failure === null
      ? { kind: read.length === 0 ? 'none' : 'done' }
      : { kind: 'failed', reason: failure };

  return { templates, lookups };
}

const alertRow = z.object({
  labels: z.record(z.string(), z.string()),
  status: z.object({ state: z.string() }).optional(),
});

// The UID of each rule an alert in the list comes from, without the rules of suppressed alerts,
// which the feed never files, so a failed lookup of one holds nothing up.
function collectRuleUIDs(body: unknown): string[] {
  if (!Array.isArray(body)) {
    return [];
  }

  const uids = body.flatMap((row: unknown) => {
    const ruled = alertRow.safeParse(row);

    if (!ruled.success || ruled.data.status?.state === 'suppressed') {
      return [];
    }

    const ruleUID = ruled.data.labels['__alert_rule_uid__'];

    return ruleUID === undefined || ruleUID === '' ? [] : [ruleUID];
  });

  return [...new Set(uids)];
}
