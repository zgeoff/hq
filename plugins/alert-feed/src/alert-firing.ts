import { z } from 'zod';

export const alertFiring = {
  kind: 'event',
  name: 'alert-firing',

  // one firing `acts="agent"` alert of Grafana's alert list, from its labels and annotations
  payload: z.object({
    alertname: z.string(),

    // Grafana's fingerprint of the alert's labels, which names the alert instance
    fingerprint: z.string(),

    // ISO time the alert began firing, after its pending period
    startsAt: z.string(),

    // the repo the fix goes in, as owner/name
    repo: z.string(),
    summary: z.string(),
    impact: z.string(),
    firstStep: z.string(),

    // the panel, as folder / dashboard / panel
    dashboard: z.string(),
    logQuery: z.string().optional(),
    clears: z.string(),
    ownerIf: z.string().optional(),

    // the `service` label, for the build info line
    service: z.string().optional(),
    target: z.string(),

    // every label of the alert
    labels: z.record(z.string(), z.string()),

    // the rule in Grafana, under Grafana's root URL
    generatorURL: z.string(),
  }),
} as const;
