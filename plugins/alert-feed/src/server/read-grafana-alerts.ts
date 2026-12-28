import { toSettledResult } from '@zgeoff/std';
import { parseGrafanaAlerts } from './parse-grafana-alerts.ts';
import type { ParsedAlertList } from './parse-grafana-alerts.ts';
import type { AlertFeedConfig } from './types.ts';

// The firing `acts="agent"` alerts, silenced and inhibited ones too, so a silence never reads as a
// clear: each of those carries the state `suppressed`.
const alertListPath =
  '/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=true&inhibited=true&filter=acts%3D%22agent%22';

const readTimeoutMs = 30_000;

export type GrafanaRead =
  | Extract<ParsedAlertList, { readonly kind: 'parsed' }>
  | { readonly kind: 'unreachable'; readonly reason: string };

// Reads Grafana's alert list once.
export async function readGrafanaAlerts(
  config: AlertFeedConfig,
  signal: AbortSignal,
): Promise<GrafanaRead> {
  const readSignal = AbortSignal.any([signal, AbortSignal.timeout(readTimeoutMs)]);

  const answered = await toSettledResult(
    config.fetch(`${config.grafana.url}${alertListPath}`, {
      headers: { authorization: `Bearer ${config.grafana.token}`, accept: 'application/json' },
      signal: readSignal,
    }),
  );

  if (answered.status === 'rejected') {
    return { kind: 'unreachable', reason: describeError(answered.reason) };
  }

  const response = answered.value;

  if (!response.ok) {
    return { kind: 'unreachable', reason: `Grafana answered ${response.status}` };
  }

  const body = await toSettledResult(response.json());

  if (body.status === 'rejected') {
    return {
      kind: 'unreachable',
      reason: `Grafana's answer is not JSON: ${describeError(body.reason)}`,
    };
  }

  const parsed = parseGrafanaAlerts(body.value);

  return parsed.kind === 'parsed'
    ? parsed
    : { kind: 'unreachable', reason: "Grafana's answer is not a list of alerts" };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
