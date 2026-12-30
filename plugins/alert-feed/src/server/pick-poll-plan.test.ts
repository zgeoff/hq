import { expect, test } from 'bun:test';
import { pickPollPlan } from './pick-poll-plan.ts';

function setupTest() {
  const dueAlert = {
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:00:00.000Z',
    repo: 'zgeoff/cloud',
    summary: 'backup/restic is 2h late',
    impact: 'Backups have stopped landing.',
    firstStep: "Read the logs of the CronJob's last failed job.",
    dashboard: 'Cluster / CronJobs / Last success',
    clears: 'A run of the CronJob succeeds.',
    target: "each CronJob succeeds within 1.5 times its schedule's interval",
    labels: { alertname: 'CronJobStale' },
    generatorURL: '',
  };

  const earlyAlert = { ...dueAlert, fingerprint: '0f1e', startsAt: '2026-12-20T04:09:00.000Z' };

  return { dueAlert, earlyAlert };
}

test('it delivers the due alerts and ends or tells every item but those of the alerts that fire', () => {
  const ctx = setupTest();

  expect(
    pickPollPlan(
      {
        kind: 'parsed',
        alerts: [ctx.dueAlert, ctx.earlyAlert],
        skipped: [
          { key: 'alert/DiskFilling/aa/2026-12-20T04:00:00.000Z', reason: 'it has no label repo' },
        ],
        held: ['alert/PodCrashLooping/bb/2026-12-20T04:00:00.000Z'],
      },
      Date.parse('2026-12-20T04:10:00.000Z'),
    ),
  ).toStrictEqual({
    firing: 4,
    due: [ctx.dueAlert],
    skipLines: [
      "alert feed: can't file alert/DiskFilling/aa/2026-12-20T04:00:00.000Z: it has no label repo",
    ],
    firingKeys: new Set([
      'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z',
      'alert/CronJobStale/0f1e/2026-12-20T04:09:00.000Z',
      'alert/DiskFilling/aa/2026-12-20T04:00:00.000Z',
      'alert/PodCrashLooping/bb/2026-12-20T04:00:00.000Z',
    ]),
    holdReason: null,
  });
});

test('it still delivers the due alerts, and holds every clear, while an alert with no key fires', () => {
  const ctx = setupTest();

  expect(
    pickPollPlan(
      {
        kind: 'parsed',
        alerts: [ctx.dueAlert],
        skipped: [{ key: null, reason: 'it has no labels, fingerprint or valid start' }],
        held: [],
      },
      Date.parse('2026-12-20T04:10:00.000Z'),
    ),
  ).toStrictEqual({
    firing: 2,
    due: [ctx.dueAlert],
    skipLines: ["alert feed: can't file an alert: it has no labels, fingerprint or valid start"],
    firingKeys: new Set(['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z']),
    holdReason: 'an alert fires with no key: it has no labels, fingerprint or valid start',
  });
});
