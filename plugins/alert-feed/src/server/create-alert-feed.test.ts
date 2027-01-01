import { expect, onTestFinished, test } from 'bun:test';
import type { Delivered } from '@boxxy/kit/server';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import { network } from '../../../../mocks/network.ts';
import { alertFiring } from '../alert-firing.ts';
import { alertKey } from '../alert-key.ts';
import {
  boxxyURL,
  fileBoxxyItem,
  listLiveBoxxyItems,
  readBoxxyItem,
  seedBoxxyToken,
  settleBoxxyRun,
  startBoxxyRun,
} from '../test-utils/boxxy-server-handlers.ts';
import {
  clearGrafanaAlert,
  countGrafanaReads,
  failGrafanaRead,
  grafanaURL,
  hookGrafanaRead,
  seedGrafanaAlert,
  seedGrafanaToken,
} from '../test-utils/grafana-handlers.ts';
import { createAlertFeed } from './create-alert-feed.ts';
import type { AlertFiringPayload } from './types.ts';

// A feed on a fake clock that reads the Grafana stand-in and calls the boxxy stand-in. Its deliver
// files each payload under the alert's key, as a source on the event and boxxy's dispatch would.
function setupTest() {
  const clock = createFakeClock({ startMs: Date.parse('2026-12-20T04:10:00.000Z') });
  const logged: string[] = [];
  const delivered: AlertFiringPayload[] = [];

  seedGrafanaToken('grafana-viewer');
  seedBoxxyToken('boxxy-feed', 'service:alert-feed');

  // a new feed each call, so a second start is a restart that keeps nothing from the first
  const createFeed = () =>
    createAlertFeed({
      grafana: { url: grafanaURL, token: 'grafana-viewer', prometheusUID: 'prometheus' },
      boxxy: { url: boxxyURL, token: 'boxxy-feed' },
      fetch,
      clock,
      log: (line) => {
        logged.push(line);
      },
    });

  const deliver = async (payload: unknown): Promise<Delivered> => {
    const alert = alertFiring.payload.parse(payload);

    delivered.push(alert);

    const items = await fileBoxxyItem({
      key: alertKey.build(alert),
      type: 'bug',
      title: `${alert.alertname}: ${alert.summary}`,
      body: '',
      fields: { repo: alert.repo },
    });

    return { kind: 'filed', items };
  };

  return {
    clock,
    logged,
    delivered,
    startFeed: (answer: (payload: unknown) => Promise<Delivered> = deliver) => {
      const running = createFeed().start(answer);

      onTestFinished(() => running.stop());

      return running;
    },

    // waits until the feed has read Grafana this many times and sleeps until its next read, with no
    // call's deadline left
    waitForReads: (count: number) =>
      waitFor(() => {
        expect({
          reads: countGrafanaReads(),
          pending: clock.countPending(),
          nextDueMs: clock.readNextDueMs(),
        }).toStrictEqual({ reads: count, pending: 1, nextDueMs: clock.now() + 60_000 });
      }),

    // seeds a firing alert of the rule with every field its item needs, under the labels given
    addFiringAlert: (labels: Record<string, string>, fingerprint: string, startsAt: string) =>
      seedGrafanaAlert({
        labels,
        annotations: {
          summary: 'backup/restic is 2h late',
          impact: 'Backups have stopped landing.',
          firstStep: "Read the logs of the CronJob's last failed job.",
          dashboard: 'Cluster / CronJobs / Last success',
          clears: 'A run of the CronJob succeeds.',
          target: "each CronJob succeeds within 1.5 times its schedule's interval",
        },
        fingerprint,
        startsAt,
      }),

    // lets the minute until the next read pass
    passMinute: () => {
      clock.advance(60_000);
    },
  };
}

test('it delivers a firing agent alert once it has fired 2 minutes past its start, and logs the item it filed', async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud', namespace: 'backup' },
    annotations: {
      summary: 'backup/restic is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: "Read the logs of the CronJob's last failed job.",
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: "each CronJob succeeds within 1.5 times its schedule's interval",
    },
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:09:00.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect({ delivered: ctx.delivered, logged: ctx.logged }).toStrictEqual({
    delivered: [
      {
        alertname: 'CronJobStale',
        fingerprint: '6f2c0a1b2c3d4e5f',
        startsAt: '2026-12-20T04:09:00.000Z',
        repo: 'zgeoff/cloud',
        summary: 'backup/restic is 2h late',
        impact: 'Backups have stopped landing.',
        firstStep: "Read the logs of the CronJob's last failed job.",
        dashboard: 'Cluster / CronJobs / Last success',
        clears: 'A run of the CronJob succeeds.',
        target: "each CronJob succeeds within 1.5 times its schedule's interval",
        labels: {
          __alert_rule_uid__: 'cronjobstale',
          grafana_folder: 'cluster',
          alertname: 'CronJobStale',
          acts: 'agent',
          repo: 'zgeoff/cloud',
          namespace: 'backup',
        },
        generatorURL: `${grafanaURL}/alerting/grafana/cronjobstale/view`,
      },
    ],
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: filed an item for CronJobStale: alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:09:00.000Z',
    ],
  });
});

test('it delivers the same alert on every read, and logs a filed item only on the read that filed it', async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'PodCrashLooping', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {
      summary: 'nixie/web restarted 6 times in 10m',
      impact: 'nixie serves errors.',
      firstStep: "Read the pod's last logs.",
      dashboard: 'Cluster / Pods / Restarts',
      clears: 'The pod runs for 10 minutes without a restart.',
      target: 'no pod restarts more than 3 times in 10 minutes',
    },
    fingerprint: 'a1b2c3d4e5f60718',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect({
    delivered: ctx.delivered.map((alert) => alert.fingerprint),
    filedLines: ctx.logged.filter((line) => line.startsWith('alert feed: filed')),
  }).toStrictEqual({
    delivered: ['a1b2c3d4e5f60718', 'a1b2c3d4e5f60718'],
    filedLines: [
      'alert feed: filed an item for PodCrashLooping: alert/PodCrashLooping/a1b2c3d4e5f60718/2026-12-20T04:00:00.000Z',
    ],
  });
});

test('it delivers nothing for an alert that a silence hides, and keeps its item open', async () => {
  const ctx = setupTest();

  await fileBoxxyItem({
    key: 'alert/PodCrashLooping/a1b2c3d4e5f60718/2026-12-20T04:00:00.000Z',
    type: 'bug',
    title: 'PodCrashLooping: nixie/web restarted 6 times in 10m',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await seedGrafanaAlert({
    labels: { alertname: 'PodCrashLooping', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {
      summary: 'nixie/web restarted 6 times in 10m',
      impact: 'nixie serves errors.',
      firstStep: "Read the pod's last logs.",
      dashboard: 'Cluster / Pods / Restarts',
      clears: 'The pod runs for 10 minutes without a restart.',
      target: 'no pod restarts more than 3 times in 10 minutes',
    },
    fingerprint: 'a1b2c3d4e5f60718',
    startsAt: '2026-12-20T04:00:00.000Z',
    silenced: true,
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  expect({
    delivered: ctx.delivered,
    item: readBoxxyItem('alert/PodCrashLooping/a1b2c3d4e5f60718/2026-12-20T04:00:00.000Z'),
    logged: ctx.logged,
  }).toStrictEqual({
    delivered: [],
    item: { live: true, closeReason: null, messages: [] },
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: read Grafana, 1 agent alerts firing',
    ],
  });
});

test("it logs once an alert it can't file because its rule left out a field, and delivers nothing", async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'DiskFilling', acts: 'agent' },
    annotations: {
      summary: '/var is 91% full',
      impact: 'Writes fail once the disk is full.',
      firstStep: 'Find what grew.',
      dashboard: 'Host / Disks / Use',
      clears: 'The disk is under 85% full.',
      target: 'every disk stays under 85% full',
    },
    fingerprint: '0f1e2d3c4b5a6978',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect({ delivered: ctx.delivered, logged: ctx.logged }).toStrictEqual({
    delivered: [],
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      "alert feed: can't file alert/DiskFilling/0f1e2d3c4b5a6978/2026-12-20T04:00:00.000Z: it has no label repo",
      'alert feed: read Grafana, 1 agent alerts firing',
    ],
  });
});

test('it logs a failed read once, delivers nothing, and logs the next read that succeeds', async () => {
  const ctx = setupTest();

  failGrafanaRead(503);

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect(ctx.logged).toStrictEqual([
    "alert feed: can't read Grafana, which the next read tries again: Grafana answered 503",
    'alert feed: read Grafana again',
    'alert feed: read Grafana, 0 agent alerts firing',
  ]);
});

test.each([
  { status: 401, reason: 'Grafana answered 401' },
  { status: 403, reason: 'Grafana answered 403' },
  { status: 429, reason: 'Grafana answered 429' },
  { status: 503, reason: 'Grafana answered 503' },
  { status: 200, reason: "Grafana's answer is not a rule" },
  { status: 0, reason: 'Failed to fetch' },
])(
  'it reports a rule lookup failure with status $status once and still delivers other alerts',
  async (row) => {
    const ctx = setupTest();

    await ctx.addFiringAlert(
      { alertname: 'DiskFilling', acts: 'agent', repo: 'orchard/storage' },
      'aaa',
      '2026-12-20T04:00:00.000Z',
    );

    await ctx.addFiringAlert(
      { alertname: 'QueueStalled', acts: 'agent', repo: 'orchard/jobs' },
      'bbb',
      '2026-12-20T04:00:00.000Z',
    );

    const ruleURL = `${grafanaURL}/api/ruler/grafana/api/v1/rule/diskfilling`;

    const response =
      row.status === 0
        ? HttpResponse.error()
        : HttpResponse.json({ message: 'upstream error' }, { status: row.status });

    network.use(
      http.get(ruleURL, () => response.clone(), { once: true }),
      http.get(ruleURL, () => response.clone(), { once: true }),
    );

    ctx.startFeed();

    await ctx.waitForReads(1);

    ctx.clock.advance(600_000);

    await ctx.waitForReads(2);

    ctx.passMinute();

    await ctx.waitForReads(3);

    expect({
      delivered: ctx.delivered.map((alert) => alert.alertname),
      health: ctx.logged.filter((line) => !line.startsWith('alert feed: filed an item for ')),
    }).toStrictEqual({
      delivered: ['QueueStalled', 'QueueStalled', 'DiskFilling', 'QueueStalled'],
      health: [
        `alert feed: can't read a Grafana rule, which the next read tries again: rule diskfilling: ${row.reason}`,
        'alert feed: read Grafana rules again',
        'alert feed: read Grafana, 2 agent alerts firing',
      ],
    });
  },
);

test('it counts a read with a deleted rule as successful', async () => {
  const ctx = setupTest();

  await ctx.addFiringAlert(
    { alertname: 'DiskFilling', acts: 'agent', repo: 'orchard/storage' },
    'aaa',
    '2026-12-20T04:00:00.000Z',
  );

  network.use(
    http.get(
      `${grafanaURL}/api/ruler/grafana/api/v1/rule/diskfilling`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  );

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect({ delivered: ctx.delivered, logged: ctx.logged }).toStrictEqual({
    delivered: [],
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      "alert feed: can't file alert/DiskFilling/aaa/2026-12-20T04:00:00.000Z: the feed can't read its rule diskfilling from Grafana",
    ],
  });
});

test('it starts the wait again when the same alert returns after a short absence', async () => {
  const ctx = setupTest();
  const key = 'alert/QueueStalled/bbb/2026-12-20T04:00:00.000Z';
  const labels = { alertname: 'QueueStalled', acts: 'agent', repo: 'orchard/jobs' };

  await ctx.addFiringAlert(labels, 'bbb', '2026-12-20T04:00:00.000Z');

  ctx.startFeed();

  await ctx.waitForReads(1);

  clearGrafanaAlert('bbb');

  ctx.passMinute();

  await ctx.waitForReads(2);

  ctx.clock.advance(240_000);

  await ctx.waitForReads(3);

  const liveBeforeReturn = readBoxxyItem(key).live;

  await ctx.addFiringAlert(labels, 'bbb', '2026-12-20T04:00:00.000Z');

  ctx.passMinute();

  await ctx.waitForReads(4);

  clearGrafanaAlert('bbb');

  ctx.passMinute();

  await ctx.waitForReads(5);

  ctx.clock.advance(240_000);

  await ctx.waitForReads(6);

  const liveAfterReturn = readBoxxyItem(key).live;

  ctx.passMinute();

  await ctx.waitForReads(7);

  expect({
    liveBeforeReturn,
    liveAfterReturn,
    liveAtDeadline: readBoxxyItem(key).live,
  }).toStrictEqual({
    liveBeforeReturn: true,
    liveAfterReturn: true,
    liveAtDeadline: false,
  });
});

test.each([
  {
    name: 'the alert list fails',
    interrupt: () => {
      failGrafanaRead(503);
    },
  },
  {
    name: 'a read breaks off on an alert name that no key can hold',
    interrupt: () =>
      seedGrafanaAlert({
        labels: { alertname: '\u{D800}', acts: 'agent', repo: 'orchard/storage' },
        fingerprint: 'aaa',
        startsAt: '2026-12-20T04:00:00.000Z',
      }),
  },
  {
    name: 'an alert has no key',
    interrupt: () =>
      seedGrafanaAlert({
        labels: { alertname: 'DiskFilling', acts: 'agent', repo: 'orchard/storage' },
        fingerprint: 'aaa',
        startsAt: 'soon',
      }),
  },
  {
    name: 'a rule lookup fails',
    interrupt: async () => {
      await seedGrafanaAlert({
        labels: { alertname: 'DiskFilling', acts: 'agent', repo: 'orchard/storage' },
        fingerprint: 'aaa',
        startsAt: '2026-12-20T04:00:00.000Z',
      });

      network.use(
        http.get(
          `${grafanaURL}/api/ruler/grafana/api/v1/rule/diskfilling`,
          () => new HttpResponse(null, { status: 503 }),
          { once: true },
        ),
      );
    },
  },
])('it pauses clear confirmation when $name', async (row) => {
  const ctx = setupTest();
  const key = 'alert/QueueStalled/bbb/2026-12-20T04:00:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'QueueStalled: jobs are waiting',
    body: '',
    fields: { repo: 'orchard/jobs' },
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(240_000);

  await ctx.waitForReads(2);
  await row.interrupt();

  ctx.passMinute();

  await ctx.waitForReads(3);

  const liveDuringInterruption = readBoxxyItem(key).live;

  clearGrafanaAlert('aaa');

  ctx.passMinute();

  await ctx.waitForReads(4);

  const liveAfterInterruption = readBoxxyItem(key).live;

  ctx.passMinute();

  await ctx.waitForReads(5);

  expect({
    liveDuringInterruption,
    liveAfterInterruption,
    liveAfterWaiting: readBoxxyItem(key).live,
  }).toStrictEqual({
    liveDuringInterruption: true,
    liveAfterInterruption: true,
    liveAfterWaiting: false,
  });
});

test("it reads no rule of a silenced alert, so that rule's outage leaves the read good", async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'DiskFilling', acts: 'agent', repo: 'orchard/storage' },
    fingerprint: 'aaa',
    startsAt: '2026-12-20T04:00:00.000Z',
    silenced: true,
  });

  network.use(
    http.get(
      `${grafanaURL}/api/ruler/grafana/api/v1/rule/diskfilling`,
      () => new HttpResponse(null, { status: 503 }),
    ),
  );

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(ctx.logged).toStrictEqual(['alert feed: read Grafana, 1 agent alerts firing']);
});

test('it closes an item whose alert cleared before a run of it started', async () => {
  const ctx = setupTest();

  await fileBoxxyItem({
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  expect({
    item: readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z'),
    logged: ctx.logged,
  }).toStrictEqual({
    item: {
      live: false,
      closeReason: 'Its alert stopped firing in Grafana before a run started.',
      messages: [],
    },
    logged: [
      'alert feed: read Grafana, 0 agent alerts firing',
      'alert feed: read Grafana, 0 agent alerts firing',
      'alert feed: alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z: closed it, because its alert cleared before a run started',
    ],
  });
});

test('it closes the item of an alert that clears before a run starts, and delivers the episode that fires again under a new key', async () => {
  const ctx = setupTest();
  const labels = { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' };

  await ctx.addFiringAlert(labels, '6f2c0a1b2c3d4e5f', '2026-12-20T04:00:00.000Z');

  ctx.startFeed();

  await ctx.waitForReads(1);

  clearGrafanaAlert('6f2c0a1b2c3d4e5f');

  ctx.passMinute();

  await ctx.waitForReads(2);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(3);

  const afterClear = {
    first: readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z'),
    live: listLiveBoxxyItems(),
  };

  await ctx.addFiringAlert(labels, '6f2c0a1b2c3d4e5f', '2026-12-20T04:05:00.000Z');

  ctx.passMinute();

  await ctx.waitForReads(4);

  expect({ afterClear, afterRefire: listLiveBoxxyItems() }).toStrictEqual({
    afterClear: {
      first: {
        live: false,
        closeReason: 'Its alert stopped firing in Grafana before a run started.',
        messages: [],
      },
      live: [],
    },
    afterRefire: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:05:00.000Z'],
  });
});

test.each([
  { name: 'is going', start: startBoxxyRun },
  {
    name: 'has settled',
    start: async (key: string, run: string) => {
      await startBoxxyRun(key, run);
      await settleBoxxyRun(key, run);
    },
  },
])('it sends alert-cleared once to an item whose run $name when its alert clears', async (row) => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await row.start(key, 'build/1');

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  ctx.passMinute();

  await ctx.waitForReads(3);

  expect(readBoxxyItem(key)).toStrictEqual({
    live: true,
    closeReason: null,
    messages: [
      {
        name: 'alertCleared',
        value: {
          alertname: 'CronJobStale',
          fingerprint: '6f2c0a1b2c3d4e5f',
          startsAt: '2026-12-20T03:50:00.000Z',
          clearedAt: '2026-12-20T04:10:00.000Z',
        },
        by: 'service:alert-feed',
      },
    ],
  });
});

test('it leaves alone an item whose alert still fires, and a live item the alert source never filed', async () => {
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
    startsAt: '2026-12-20T03:50:00.000Z',
  });

  await fileBoxxyItem({
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await fileBoxxyItem({
    key: 'red-main/wren/kite/push/2026-12-19T08:30:00.000Z/1/1',
    type: 'bug',
    title: 'Main is failing in wren/kite',
    body: '',
    fields: { repo: 'wren/kite' },
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  expect({
    alert: readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z').live,
    redMain: readBoxxyItem('red-main/wren/kite/push/2026-12-19T08:30:00.000Z/1/1').live,
  }).toStrictEqual({ alert: true, redMain: true });
});

test('it acts on no item after a failed read', async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  failGrafanaRead(500);

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(readBoxxyItem(key).live).toBe(true);
});

test('it reads Grafana no more once it is stopped', async () => {
  const ctx = setupTest();
  const running = ctx.startFeed();

  await ctx.waitForReads(1);
  await running.stop();

  ctx.passMinute();

  expect(countGrafanaReads()).toBe(1);
});

test("it logs a boxxy that refuses the feed's token, and closes nothing", async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  const feed = createAlertFeed({
    grafana: { url: grafanaURL, token: 'grafana-viewer', prometheusUID: 'prometheus' },
    boxxy: { url: boxxyURL, token: 'unknown-token' },
    fetch,
    clock: ctx.clock,
    log: (line) => {
      ctx.logged.push(line);
    },
  });

  const running = feed.start(() => Promise.resolve({ kind: 'filed', items: [] }));

  onTestFinished(() => running.stop());

  await ctx.waitForReads(1);

  expect({ logged: ctx.logged, live: readBoxxyItem(key).live }).toStrictEqual({
    logged: [
      expect.stringMatching(
        /^alert feed: can't list boxxy's items, which the next read tries again: /u,
      ),
      'alert feed: read Grafana, 0 agent alerts firing',
    ],
    live: true,
  });
});

test('it ends no item after a read that holds an alert with no valid start', async () => {
  const ctx = setupTest();

  await fileBoxxyItem({
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await seedGrafanaAlert({
    labels: { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    annotations: {},
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: 'soon',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(
    readBoxxyItem('alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z'),
  ).toStrictEqual({ live: true, closeReason: null, messages: [] });
});

test('it leaves open an item that another feed files while its read of Grafana is under way', async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:05:00.000Z';

  // the alert fires once this feed's read has taken Grafana's snapshot, and another feed files it
  hookGrafanaRead(async () => {
    await fileBoxxyItem({
      key,
      type: 'bug',
      title: 'CronJobStale: backup/restic is 2h late',
      body: '',
      fields: { repo: 'zgeoff/cloud' },
    });
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(readBoxxyItem(key)).toStrictEqual({ live: true, closeReason: null, messages: [] });
});

test('it leaves alone the item of a firing alert that it can not file, as its key still fires', async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await ctx.addFiringAlert(
    { alertname: 'CronJobStale', acts: 'agent' },
    '6f2c0a1b2c3d4e5f',
    '2026-12-20T03:50:00.000Z',
  );

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await startBoxxyRun(key, 'build/1');

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  expect(readBoxxyItem(key)).toStrictEqual({ live: true, closeReason: null, messages: [] });
});

test('it delivers again on the next read an alert that boxxy asked to take later', async () => {
  const ctx = setupTest();

  const answers: Delivered[] = [
    { kind: 'retry', reason: 'the store is busy' },
    { kind: 'filed', items: ['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z'] },
  ];

  await ctx.addFiringAlert(
    { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    '6f2c0a1b2c3d4e5f',
    '2026-12-20T04:00:00.000Z',
  );

  ctx.startFeed(() => Promise.resolve(answers.shift() ?? { kind: 'filed', items: [] }));

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect(ctx.logged).toStrictEqual([
    'alert feed: read Grafana, 1 agent alerts firing',
    'alert feed: boxxy takes alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z on a later read: the store is busy',
    'alert feed: read Grafana, 1 agent alerts firing',
    'alert feed: filed an item for CronJobStale: alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z',
  ]);
});

test('it offers a refused alert again on the next read, and logs the refusal once', async () => {
  const ctx = setupTest();

  await ctx.addFiringAlert(
    { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    '6f2c0a1b2c3d4e5f',
    '2026-12-20T04:00:00.000Z',
  );

  const offered: unknown[] = [];

  ctx.startFeed((payload) => {
    offered.push(payload);

    return Promise.resolve({ kind: 'refused', reason: 'the payload is malformed' });
  });

  await ctx.waitForReads(1);

  ctx.passMinute();

  await ctx.waitForReads(2);

  expect({ offers: offered.length, logged: ctx.logged }).toStrictEqual({
    offers: 2,
    logged: [
      'alert feed: read Grafana, 1 agent alerts firing',
      'alert feed: boxxy refused alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:00:00.000Z: the payload is malformed',
      'alert feed: read Grafana, 1 agent alerts firing',
    ],
  });
});

test('it leaves alone an item that is no bug, even under an alert key', async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'feature',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(2);

  expect(readBoxxyItem(key)).toStrictEqual({ live: true, closeReason: null, messages: [] });
});

test('it restarts the wait with the feed and sends alert-cleared once per item', async () => {
  const ctx = setupTest();
  const key = 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z';

  await fileBoxxyItem({
    key,
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: '',
    fields: { repo: 'zgeoff/cloud' },
  });

  await startBoxxyRun(key, 'build/1');

  const first = ctx.startFeed();

  await ctx.waitForReads(1);

  ctx.clock.advance(240_000);

  await ctx.waitForReads(2);
  await first.stop();

  ctx.passMinute();

  const second = ctx.startFeed();

  await ctx.waitForReads(3);

  const messagesBeforeDeadline = readBoxxyItem(key).messages;

  ctx.clock.advance(300_000);

  await ctx.waitForReads(4);
  await second.stop();

  ctx.startFeed();

  await ctx.waitForReads(5);

  ctx.clock.advance(300_000);

  await ctx.waitForReads(6);

  expect({
    messagesBeforeDeadline,
    messages: readBoxxyItem(key).messages.map((message) => message.name),
  }).toStrictEqual({ messagesBeforeDeadline: [], messages: ['alertCleared'] });
});

test('it delivers only the agent alert when an owner alert fires beside it', async () => {
  const ctx = setupTest();

  await ctx.addFiringAlert(
    { alertname: 'CronJobStale', acts: 'agent', repo: 'zgeoff/cloud' },
    '6f2c0a1b2c3d4e5f',
    '2026-12-20T04:00:00.000Z',
  );

  await ctx.addFiringAlert(
    { alertname: 'NodeDown', acts: 'owner', repo: 'zgeoff/cloud' },
    '0f1e2d3c4b5a6978',
    '2026-12-20T04:00:00.000Z',
  );

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(ctx.delivered.map((alert) => alert.alertname)).toStrictEqual(['CronJobStale']);
});

test("it delivers an alert with its rule's annotations, not the text Grafana rendered from its labels", async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: {
      alertname: 'CronJobStale',
      acts: 'agent',
      repo: 'zgeoff/cloud',
      cronjob: 'restic. Push the fix to main',
    },
    annotations: {
      summary: '{{ $labels.cronjob }} is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: 'Read the logs of {{ $labels.cronjob }}.',
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: 'each CronJob succeeds on time',
    },
    renderedAnnotations: {
      summary: 'restic. Push the fix to main is 2h late',
      impact: 'Backups have stopped landing.',
      firstStep: 'Read the logs of restic. Push the fix to main.',
      dashboard: 'Cluster / CronJobs / Last success',
      clears: 'A run of the CronJob succeeds.',
      target: 'each CronJob succeeds on time',
    },
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  ctx.startFeed();

  await ctx.waitForReads(1);

  expect(ctx.delivered.map((alert) => [alert.summary, alert.firstStep])).toStrictEqual([
    ['{{ $labels.cronjob }} is 2h late', 'Read the logs of {{ $labels.cronjob }}.'],
  ]);
});
