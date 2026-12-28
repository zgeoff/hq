import { toSettledResult } from '@zgeoff/std';
import { parseGrafanaAlerts } from './parse-grafana-alerts.ts';
import type { ParsedAlertList } from './parse-grafana-alerts.ts';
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

  const parsed = parseGrafanaAlerts(answer.body);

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
