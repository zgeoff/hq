import type { AlertFiringPayload } from './types.ts';

// how long an alert fires past its start before the feed sends it, so a flap that clears on its own
// files nothing
const fileAfterMs = 120_000;

// The alerts that have fired long enough to file.
export function collectDueAlerts(
  alerts: readonly AlertFiringPayload[],
  nowMs: number,
): AlertFiringPayload[] {
  return alerts.filter((alert) => Date.parse(alert.startsAt) + fileAfterMs <= nowMs);
}
