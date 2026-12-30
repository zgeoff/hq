import { toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import { alertKey } from '../alert-key.ts';
import type { AlertFiringPayload, RuleTemplates } from './types.ts';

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

      // the keys of firing alerts held by a silence, an inhibition or a rule lookup failure
      readonly held: readonly string[];
    }
  | { readonly kind: 'malformed' };

// Grafana's state for an alert that no silence or inhibition holds; a row with no state counts as
// active
const activeState = 'active';
const alertState = z.object({ status: z.object({ state: z.string() }) });

// the fields that name an alert's episode, which the feed reads first, so an alert that can't be
// filed still keeps its item from clearing
const alertIdentity = z.object({
  labels: z.record(z.string(), z.string()),
  fingerprint: z.string().min(1),
  startsAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
});

// Turns Grafana's answer into one payload per alert that carries every field its item needs, with
// the annotations of the alert's rule.
export function parseGrafanaAlerts(body: unknown, ruleTemplates: RuleTemplates): ParsedAlertList {
  if (!Array.isArray(body)) {
    return { kind: 'malformed' };
  }

  const alerts: AlertFiringPayload[] = [];
  const skipped: SkippedAlert[] = [];
  const held: string[] = [];

  for (const raw of body) {
    const state = alertState.safeParse(raw);

    if (state.success && state.data.status.state !== activeState) {
      const identity = alertIdentity.safeParse(raw);
      const alertname = identity.success ? identity.data.labels['alertname'] : undefined;

      if (identity.success && alertname !== undefined && alertname !== '') {
        held.push(
          alertKey.build({
            alertname,
            fingerprint: identity.data.fingerprint,
            startsAt: identity.data.startsAt,
          }),
        );
      } else {
        skipped.push({ key: null, reason: 'it has no labels, fingerprint or valid start' });
      }

      continue;
    }

    const parsed = parseAlert(raw, ruleTemplates);

    if (parsed.kind === 'alert') {
      alerts.push(parsed.payload);
    } else if (parsed.kind === 'held') {
      held.push(parsed.key);
    } else {
      skipped.push(parsed.skipped);
    }
  }

  return { kind: 'parsed', alerts, skipped, held };
}

type ParsedAlert =
  | { readonly kind: 'alert'; readonly payload: AlertFiringPayload }
  | { readonly kind: 'held'; readonly key: string }
  | { readonly kind: 'skipped'; readonly skipped: SkippedAlert };

// the rest of the fields of one alert of Grafana's Alertmanager v2 alert list that the feed reads
const alertRest = z.object({
  generatorURL: z
    .string()
    .nullish()
    .transform((value) => value ?? ''),
});

const filled = z.string().min(1);

// the form of a repo the build worker starts a session in
const repoPattern = /^(?!\.\.?\/)[\w.-]+\/(?!\.\.?$)[\w.-]+$/u;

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

// the label Grafana sets to the UID of the rule an alert comes from
const ruleUIDLabel = '__alert_rule_uid__';

function parseAlert(raw: unknown, ruleTemplates: RuleTemplates): ParsedAlert {
  const identity = alertIdentity.safeParse(raw);

  if (!identity.success) {
    return {
      kind: 'skipped',
      skipped: { key: null, reason: 'it has no labels, fingerprint or valid start' },
    };
  }

  const alertname = identity.data.labels['alertname'];

  const key =
    alertname === undefined || alertname === ''
      ? null
      : alertKey.build({
          alertname,
          fingerprint: identity.data.fingerprint,
          startsAt: identity.data.startsAt,
        });

  const rest = alertRest.safeParse(raw);

  if (!rest.success) {
    return {
      kind: 'skipped',
      skipped: { key, reason: 'its rule link is malformed' },
    };
  }

  const alert = { data: { ...identity.data, ...rest.data } };
  const ruleUID = alert.data.labels[ruleUIDLabel];

  // the rule's own annotations, as its author wrote them: the rendered ones can repeat a label value
  // that a workload sets, and the item's text reaches a build agent
  const templates = ruleUID === undefined ? undefined : ruleTemplates.get(ruleUID);

  if (templates === null && key !== null) {
    return { kind: 'held', key };
  }

  if (templates === undefined || templates === null) {
    return {
      kind: 'skipped',
      skipped: {
        key,
        reason:
          ruleUID === undefined
            ? 'it names no rule'
            : `the feed can't read its rule ${ruleUID} from Grafana`,
      },
    };
  }

  const labels = ruleLabels.safeParse(alert.data.labels);
  const annotations = ruleAnnotations.safeParse(templates);

  if (!labels.success || !annotations.success) {
    const missing = [
      ...(labels.error?.issues ?? []).map((issue) => `label ${issue.path.join('.')}`),
      ...(annotations.error?.issues ?? []).map((issue) => `annotation ${issue.path.join('.')}`),
    ];

    return { kind: 'skipped', skipped: { key, reason: `it has no ${missing.join(', ')}` } };
  }

  // the build worker starts a session only in an `owner/name` repo, so a bug for any other would
  // hold one of its alert name's open slots and never run
  if (!repoPattern.test(labels.data.repo)) {
    return {
      kind: 'skipped',
      skipped: {
        key,
        reason: `the rule ${labels.data.alertname} needs a repo label of the form owner/name, and has ${JSON.stringify(labels.data.repo)}`,
      },
    };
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
