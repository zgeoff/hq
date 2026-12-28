import { expect, test } from 'bun:test';
import { collectDueAlerts } from './collect-due-alerts.ts';

test.each([
  { startsAt: '2026-12-20T04:08:00.000Z', isDue: true },
  { startsAt: '2026-12-20T04:08:00.001Z', isDue: false },
  { startsAt: '2026-12-20T04:00:00.000Z', isDue: true },
  { startsAt: '2026-12-20T04:09:59.000Z', isDue: false },
])('it sends an alert that started at $startsAt at 04:10: $isDue', (row) => {
  const alert = {
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: row.startsAt,
    repo: 'zgeoff/cloud',
    summary: 'backup/restic is 2h late',
    impact: 'Backups have stopped landing.',
    firstStep: "Read the logs of the CronJob's last failed job.",
    dashboard: 'Cluster / CronJobs / Last success',
    clears: 'A run of the CronJob succeeds.',
    target: "each CronJob succeeds within 1.5 times its schedule's interval",
    labels: { alertname: 'CronJobStale' },
    generatorURL: 'https://grafana.example.test/alerting/grafana/cronjobstale/view',
  };

  const expected = row.isDue ? [alert] : [];

  expect(collectDueAlerts([alert], Date.parse('2026-12-20T04:10:00.000Z'))).toStrictEqual(expected);
});
