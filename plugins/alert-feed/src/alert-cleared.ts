import { z } from 'zod';

// The message the feed sends an item whose run has started, once the item's alert stops firing.
export const alertCleared = z.object({
  alertname: z.string(),
  fingerprint: z.string(),
  startsAt: z.string(),

  // ISO time of the first read of Grafana that no longer held the alert
  clearedAt: z.string(),
});
