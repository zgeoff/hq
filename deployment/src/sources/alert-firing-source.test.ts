import { expect, onTestFinished, test } from 'bun:test';
import type { Delivered } from '@boxxy/kit/server';
import { alertFiring } from '@zgeoff/boxxy-alert-feed';
import { alertFeed } from '@zgeoff/boxxy-alert-feed/server';
import {
  boxxyURL,
  fileBoxxyItem,
  listLiveBoxxyItems,
  readBoxxyItem,
  seedBoxxyToken,
  startBoxxyRun,
} from '@zgeoff/boxxy-alert-feed/test-utils/boxxy-server-handlers';
import {
  clearGrafanaAlert,
  countGrafanaReads,
  grafanaURL,
  seedGrafanaAlert,
  seedGrafanaToken,
} from '@zgeoff/boxxy-alert-feed/test-utils/grafana-handlers';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { bug } from '../item-types/bug.ts';
import { fireBuiltSource } from '../test-utils/fire-built-source.ts';
import { alertFiringSource } from './alert-firing-source.ts';
import { renderAlertBody } from './render-alert-body.ts';

// The source alone, and the alert feed of the server install on a fake clock, reading the Grafana
// stand-in. The feed's deliver runs the source as boxxy's dispatch does: with the keys of the
// source's open items as `live`, filing each filing whose key the boxxy stand-in doesn't hold.
function setupTest() {
  const clock = createFakeClock({ startMs: Date.parse('2026-12-20T04:10:00.000Z') });
  const logged: string[] = [];

  seedGrafanaToken('grafana-viewer');
  seedBoxxyToken('boxxy-feed', 'service:alert-feed');

  const feed = alertFeed({
    grafana: { url: grafanaURL, token: 'grafana-viewer' },
    boxxy: { url: boxxyURL, token: 'boxxy-feed' },
    fetch,
    clock,
    log: (line) => {
      logged.push(line);
    },
  }).feeds['alert-firing'];

  invariant(feed, 'the plug-in has no alert-firing feed');

  const deliver = async (payload: unknown): Promise<Delivered> => {
    const filings = alertFiringSource.file({
      at: new Date(clock.now()).toISOString(),
      live: listLiveBoxxyItems().filter((key) => key.startsWith('alert/')),
      payload: alertFiring.payload.parse(payload),
    });

    const filed = await Promise.all(
      filings.map((filing) =>
        fileBoxxyItem({
          key: filing.key,
          type: filing.type,
          title: filing.title,
          body: filing.body ?? '',
          fields: filing.fields,
        }),
      ),
    );

    return { kind: 'filed', items: filed.flat() };
  };

  return {
    clock,
    file: alertFiringSource.file,
    logged,
    startFeed: () => {
      const running = feed.start(deliver);

      onTestFinished(() => running.stop());
    },

    // waits until the feed has read Grafana this many times and sleeps until its next read
    waitForReads: (count: number) =>
      waitFor(() => {
        expect({
          reads: countGrafanaReads(),
          pending: clock.countPending(),
          nextDueMs: clock.readNextDueMs(),
        }).toStrictEqual({ reads: count, pending: 1, nextDueMs: clock.now() + 60_000 });
      }),
    passMinute: () => {
      clock.advance(60_000);
    },
  };
}

test('it files one bug for a firing alert, titled with the alert name, under the key of its episode', () => {
  const ctx = setupTest();

  const payload = alertFiring.payload.parse({
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:10:00.000Z',
    repo: 'zgeoff/cloud',
    summary: 'backup/restic is 2h late',
    impact: 'Backups have stopped landing.',
    firstStep: "Read the logs of the CronJob's last failed job.",
    dashboard: 'Cluster / CronJobs / Last success',
    clears: 'A run of the CronJob succeeds.',
    target: "each CronJob succeeds within 1.5 times its schedule's interval",
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    generatorURL: 'https://grafana.example.test/alerting/grafana/cronjobstale/view',
  });

  expect(ctx.file({ at: '2026-12-20T04:12:00.000Z', live: [], payload })).toStrictEqual([
    {
      key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
      type: 'bug',
      title: 'CronJobStale: backup/restic is 2h late',
      body: renderAlertBody(payload),
      fields: {
        repo: 'zgeoff/cloud',
        acceptance: [
          'The pull request fixes the cause of the alert, and shows the proof that it does.',
        ],
        alert: 'CronJobStale',
      },
    },
  ]);
});

test("it files fields that fit the bug item type's input", () => {
  const ctx = setupTest();

  const payload = alertFiring.payload.parse({
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:10:00.000Z',
    repo: 'zgeoff/cloud',
    summary: 'backup/restic is 2h late',
    impact: 'Backups have stopped landing.',
    firstStep: "Read the logs of the CronJob's last failed job.",
    dashboard: 'Cluster / CronJobs / Last success',
    clears: 'A run of the CronJob succeeds.',
    target: "each CronJob succeeds within 1.5 times its schedule's interval",
    labels: { alertname: 'CronJobStale' },
    generatorURL: 'https://grafana.example.test/alerting/grafana/cronjobstale/view',
  });

  const filings = ctx.file({ at: '2026-12-20T04:12:00.000Z', live: [], payload });

  expect(bug.schema.parse(filings[0]?.fields)).toStrictEqual({
    repo: 'zgeoff/cloud',
    acceptance: [
      'The pull request fixes the cause of the alert, and shows the proof that it does.',
    ],
    alert: 'CronJobStale',
    designMode: 'agent',
    endsUnresolved: false,
    rollout: null,
    tell: false,
    urgent: false,
    waitsFor: [],
  });
});

test.each([
  {
    case: 'an open item of the same instance from an earlier start',
    live: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:00:00.000Z'],
    filed: [],
  },
  {
    case: '3 open items of the alert name',
    live: [
      'alert/CronJobStale/aaaa/2026-12-20T03:00:00.000Z',
      'alert/CronJobStale/bbbb/2026-12-20T03:00:00.000Z',
      'alert/CronJobStale/cccc/2026-12-20T03:00:00.000Z',
    ],
    filed: [],
  },
  {
    case: '2 open items of the alert name',
    live: [
      'alert/CronJobStale/aaaa/2026-12-20T03:00:00.000Z',
      'alert/CronJobStale/bbbb/2026-12-20T03:00:00.000Z',
    ],
    filed: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z'],
  },
  {
    case: '3 open items of another alert name',
    live: [
      'alert/PodCrashLooping/aaaa/2026-12-20T03:00:00.000Z',
      'alert/PodCrashLooping/bbbb/2026-12-20T03:00:00.000Z',
      'alert/PodCrashLooping/cccc/2026-12-20T03:00:00.000Z',
    ],
    filed: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z'],
  },
  {
    case: '3 open items of an alert name with a slash that starts with this one',
    live: [
      'alert/CronJobStale%2Fdaily/aaaa/2026-12-20T03:00:00.000Z',
      'alert/CronJobStale%2Fdaily/bbbb/2026-12-20T03:00:00.000Z',
      'alert/CronJobStale%2Fdaily/cccc/2026-12-20T03:00:00.000Z',
    ],
    filed: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z'],
  },
  {
    case: 'an open item of an alert name that starts with this one',
    live: ['alert/CronJobStaleLong/6f2c0a1b2c3d4e5f/2026-12-20T03:00:00.000Z'],
    filed: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z'],
  },
])('it files $filed while the source holds $case', (row) => {
  const ctx = setupTest();

  const payload = alertFiring.payload.parse({
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:10:00.000Z',
    repo: 'zgeoff/cloud',
    summary: 'backup/restic is 2h late',
    impact: 'Backups have stopped landing.',
    firstStep: "Read the logs of the CronJob's last failed job.",
    dashboard: 'Cluster / CronJobs / Last success',
    clears: 'A run of the CronJob succeeds.',
    target: "each CronJob succeeds within 1.5 times its schedule's interval",
    labels: { alertname: 'CronJobStale' },
    generatorURL: 'https://grafana.example.test/alerting/grafana/cronjobstale/view',
  });

  const filings = ctx.file({ at: '2026-12-20T04:12:00.000Z', live: row.live, payload });

  expect(filings.map((filing) => filing.key)).toStrictEqual([...row.filed]);
});

test('it files one item for an alert that fired 2 minutes past its start, and none on the reads after', async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {
      summary: 'backup/restic is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: "Read the logs of the CronJob's last failed job.",
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: "each CronJob succeeds within 1.5 times its schedule's interval",
    },
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:08:30.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  ctx.passMinute();

  await ctx.waitForReads(3);

  expect({ live: listLiveBoxxyItems(), logged: ctx.logged }).toStrictEqual({
    live: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:08:30.000Z'],
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: filed an item for CronJobStale: alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:08:30.000Z',
      'alert feed: read Grafana, 1 agent alerts firing',
    ],
  });
});

test('it closes the item of an alert that clears before a run starts, and files a new item when the alert fires again', async () => {
  const ctx = setupTest();

  const alert = {
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {
      summary: 'backup/restic is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: "Read the logs of the CronJob's last failed job.",
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: "each CronJob succeeds within 1.5 times its schedule's interval",
    },
    fingerprint: '6f2c0a1b2c3d4e5f',
  };

  await seedGrafanaAlert({ ...alert, startsAt: '2026-12-20T04:00:00.000Z' });

  ctx.startFeed();

  await ctx.waitForReads(1);

  clearGrafanaAlert('6f2c0a1b2c3d4e5f');

  ctx.passMinute();

  await ctx.waitForReads(2);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(3);

  await seedGrafanaAlert({ ...alert, startsAt: '2026-12-20T04:05:00.000Z' });

  ctx.passMinute();

  await ctx.waitForReads(4);

  expect({
    first: readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z'),
    live: listLiveBoxxyItems(),
  }).toStrictEqual({
    first: {
      live: false,
      closeReason: 'Its alert stopped firing in Grafana before a run started.',
      messages: [],
    },
    live: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:05:00.000Z'],
  });
});

test('it sends alert-cleared to the item of an alert that clears once its run has started', async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {
      summary: 'backup/restic is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: "Read the logs of the CronJob's last failed job.",
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: "each CronJob succeeds within 1.5 times its schedule's interval",
    },
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  await startBoxxyRun('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z', 'build/1');

  clearGrafanaAlert('6f2c0a1b2c3d4e5f');

  ctx.passMinute();

  await ctx.waitForReads(2);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(3);

  expect(
    readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z'),
  ).toStrictEqual({
    live: true,
    closeReason: null,
    messages: [
      {
        name: 'alertCleared',
        value: {
          alertname: 'CronJobStale',
          fingerprint: '6f2c0a1b2c3d4e5f',
          startsAt: '2026-12-20T04:00:00.000Z',
          clearedAt: '2026-12-20T04:11:00.000Z',
        },
        by: 'service:alert-feed',
      },
    ],
  });
});

test('it files nothing new for an alert name while 3 of its items are open', async () => {
  const ctx = setupTest();

  for (const fingerprint of ['aaaa', 'bbbb', 'cccc', 'dddd']) {
    await seedGrafanaAlert({
      labels: {
        alertname: 'PodCrashLooping',
        acts: 'agent',
        repo: 'zgeoff/cloud',
        pod: fingerprint,
      },
      annotations: {
        summary: `nixie/${fingerprint} restarted 6 times in 10m`,
        impact: 'nixie serves errors.',
        firstStep: "Read the pod's last logs.",
        dashboard: 'Cluster / Pods / Restarts',
        clears: 'The pod runs for 10 minutes without a restart.',
        target: 'no pod restarts more than 3 times in 10 minutes',
      },
      fingerprint,
      startsAt: '2026-12-20T04:00:00.000Z',
    });
  }

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(listLiveBoxxyItems()).toStrictEqual([
    'alert/PodCrashLooping/aaaa/2026-12-20T04:00:00.000Z',
    'alert/PodCrashLooping/bbbb/2026-12-20T04:00:00.000Z',
    'alert/PodCrashLooping/cccc/2026-12-20T04:00:00.000Z',
  ]);
});

test("it files an alert's bug when the boxxy server's own loader runs the built deployment", async () => {
  const fired = await fireBuiltSource({
    source: 'alert-firing',
    at: '2026-12-20T04:12:00.000Z',
    live: [],
    payload: {
      alertname: 'DiskFilling',
      fingerprint: '0f1e2d3c4b5a6978',
      startsAt: '2026-12-20T04:00:00.000Z',
      repo: 'zgeoff/cloud',
      summary: '/var is 91% full',
      impact: 'Writes fail once the disk is full.',
      firstStep: 'Find what grew.',
      dashboard: 'Host / Disks / Use',
      logQuery: '{job="journal"}',
      clears: 'The disk is under 85% full.',
      target: 'every disk stays under 85% full',
      labels: { alertname: 'DiskFilling' },
      generatorURL: 'https://grafana.example.test/alerting/grafana/diskfilling/view',
    },
  });

  expect(fired).toStrictEqual({
    kind: 'fired',
    result: {
      ok: true,
      value: [
        {
          key: 'alert/DiskFilling/0f1e2d3c4b5a6978/2026-12-20T04:00:00.000Z',
          type: 'bug',
          title: 'DiskFilling: /var is 91% full',
          body: expect.stringContaining(
            '[Host / Disks / Use](https://grafana.example.test/dashboards?query=Disks)',
          ),
          fields: {
            repo: 'zgeoff/cloud',
            acceptance: [
              'The pull request fixes the cause of the alert, and shows the proof that it does.',
            ],
            alert: 'DiskFilling',
          },
        },
      ],
    },
  });
});
