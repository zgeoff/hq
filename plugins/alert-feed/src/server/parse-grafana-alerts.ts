import { toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import { buildAlertKey } from '../build-alert-key.ts';
import type { AlertFiringPayload } from './types.ts';

interface SkippedAlert {
  // the key the alert's item would have; null when the alert has no alert name
  readonly key: string | null;
  readonly reason: string;
}

export type ParsedAlertList =
  | {
      readonly kind: 'parsed';
      readonly alerts: readonly AlertFiringPayload[];

      // the alerts that fire but can't be filed, because a rule left out a field the item needs
      readonly skipped: readonly SkippedAlert[];
    }
  | { readonly kind: 'malformed' };

// Turns Grafana's answer into one payload per alert that carries every field its item needs.
export function parseGrafanaAlerts(body: unknown): ParsedAlertList {
  if (!Array.isArray(body)) {
    return { kind: 'malformed' };
  }

  const alerts: AlertFiringPayload[] = [];
  const skipped: SkippedAlert[] = [];

  for (const raw of body) {
    const parsed = parseAlert(raw);

    if (parsed.kind === 'alert') {
      alerts.push(parsed.payload);
    } else {
      skipped.push(parsed.skipped);
    }
  }

  return { kind: 'parsed', alerts, skipped };
}

type ParsedAlert =
  | { readonly kind: 'alert'; readonly payload: AlertFiringPayload }
  | { readonly kind: 'skipped'; readonly skipped: SkippedAlert };

// the fields of one alert of Grafana's Alertmanager v2 alert list that the feed reads
const grafanaAlert = z.object({
  labels: z.record(z.string(), z.string()),
  annotations: z.record(z.string(), z.string()),
  fingerprint: z.string().min(1),
  startsAt: z.string().min(1),
  generatorURL: z.string(),
});

const filled = z.string().min(1);

// an empty annotation counts as none, so the item's body leaves its line out
const optional = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

// the labels and annotations every `agent` rule sets, and the ones it may set
const ruleLabels = z.object({ alertname: filled, repo: filled, service: optional });

const ruleAnnotations = z.object({
  summary: filled,
  impact: filled,
  firstStep: filled,
  dashboard: filled,
  clears: filled,
  target: filled,
  logQuery: optional,
  ownerIf: optional,
});

function parseAlert(raw: unknown): ParsedAlert {
  const alert = grafanaAlert.safeParse(raw);

  if (!alert.success) {
    return {
      kind: 'skipped',
      skipped: { key: null, reason: 'it has no labels, annotations, fingerprint or start' },
    };
  }

  const alertname = alert.data.labels['alertname'];

  const key =
    alertname === undefined || alertname === ''
      ? null
      : buildAlertKey({
          alertname,
          fingerprint: alert.data.fingerprint,
          startsAt: alert.data.startsAt,
        });

  const labels = ruleLabels.safeParse(alert.data.labels);
  const annotations = ruleAnnotations.safeParse(alert.data.annotations);

  if (!labels.success || !annotations.success) {
    const missing = [
      ...(labels.error?.issues ?? []).map((issue) => `label ${issue.path.join('.')}`),
      ...(annotations.error?.issues ?? []).map((issue) => `annotation ${issue.path.join('.')}`),
    ];

    return { kind: 'skipped', skipped: { key, reason: `it has no ${missing.join(', ')}` } };
  }

  return {
    kind: 'alert',
    payload: toExactOptional({
      alertname: labels.data.alertname,
      fingerprint: alert.data.fingerprint,
      startsAt: alert.data.startsAt,
      repo: labels.data.repo,
      summary: annotations.data.summary,
      impact: annotations.data.impact,
      firstStep: annotations.data.firstStep,
      dashboard: annotations.data.dashboard,
      logQuery: annotations.data.logQuery,
      clears: annotations.data.clears,
      ownerIf: annotations.data.ownerIf,
      service: labels.data.service,
      target: annotations.data.target,
      labels: alert.data.labels,
      generatorURL: alert.data.generatorURL,
    }),
  };
}
