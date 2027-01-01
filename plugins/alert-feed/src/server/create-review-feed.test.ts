import { expect, onTestFinished, test } from 'bun:test';
import type { Delivered } from '@boxxy/kit/server';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { monthlyReview } from '../monthly-review.ts';
import {
  boxxyURL,
  endBoxxyItem,
  fileBoxxyItem,
  seedBoxxyToken,
} from '../test-utils/boxxy-server-handlers.ts';
import {
  grafanaURL,
  seedBackupPosts,
  seedGrafanaRule,
  seedGrafanaSilence,
  seedGrafanaStateChange,
  seedGrafanaToken,
} from '../test-utils/grafana-handlers.ts';
import { createReviewFeed, reviewIntervalMs } from './create-review-feed.ts';

type ReviewPayload = ReturnType<(typeof monthlyReview)['payload']['parse']>;

// A review feed on a fake clock, early on the first of January, that reads the Grafana stand-in and
// calls the boxxy stand-in. Its deliver files each payload under the month's key, as the review
// source and boxxy's dispatch would, so a repeat files nothing.
function setupTest(startAt = '2027-01-01T00:15:00.000Z') {
  const clock = createFakeClock({ startMs: Date.parse(startAt) });
  const logged: string[] = [];
  const delivered: ReviewPayload[] = [];
  const filed: string[] = [];

  seedGrafanaToken('grafana-viewer');
  seedBoxxyToken('boxxy-feed', 'service:alert-feed');

  // the answers boxxy gives in turn before it files, such as a refusal
  const refusals: string[] = [];

  const deliver = async (payload: unknown): Promise<Delivered> => {
    const review = monthlyReview.payload.parse(payload);

    delivered.push(review);

    const refusal = refusals.shift();

    if (refusal !== undefined) {
      return { kind: 'refused', reason: refusal };
    }

    const items = await fileBoxxyItem({
      key: `alert-review/${review.month}`,
      type: 'alert-review',
      title: `Alert review for ${review.month}`,
      body: '',
      fields: {},
    });

    filed.push(...items);

    return { kind: 'filed', items };
  };

  return {
    clock,
    logged,
    delivered,
    filed,
    refusals,
    startFeed: () => {
      const running = createReviewFeed({
        grafana: { url: grafanaURL, token: 'grafana-viewer', prometheusUID: 'prometheus' },
        boxxy: { url: boxxyURL, token: 'boxxy-feed' },
        fetch,
        clock,
        log: (line) => {
          logged.push(line);
        },
      }).start(deliver);

      onTestFinished(() => running.stop());
    },

    // waits until the feed sleeps an hour from now, with no read's deadline left
    waitForSleep: () =>
      waitFor(() => {
        expect({ pending: clock.countPending(), nextDueMs: clock.readNextDueMs() }).toStrictEqual({
          pending: 1,
          nextDueMs: clock.now() + reviewIntervalMs,
        });
      }),
    passHour: () => {
      clock.advance(reviewIntervalMs);
    },

    // December's rules, state history, silences, backup posts and alert bugs, with a change, a silence
    // and a bug on each side of the month that the review leaves out
    addDecember: async () => {
      await seedGrafanaRule({ name: 'CronJobStale', folder: 'cluster', labels: { acts: 'agent' } });
      await seedGrafanaRule({ name: 'DiskFull', folder: 'host', labels: { acts: 'owner' } });
      await seedGrafanaRule({ name: 'BoxxyDown', folder: 'alert-path' });

      const changes = [
        ['CronJobStale', 'Alerting', 'Pending', '2026-12-03T04:10:00.000Z'],
        ['CronJobStale', 'Normal', 'Alerting', '2026-12-03T06:00:00.000Z'],
        ['CronJobStale', 'Alerting', 'Pending', '2026-12-19T04:10:00.000Z'],
        ['CronJobStale', 'Alerting (Error)', 'Alerting', '2026-12-19T04:20:00.000Z'],
        ['DiskFull', 'Alerting', 'Normal', '2026-12-10T12:00:00.000Z'],
        ['BoxxyDown', 'Alerting', 'Pending', '2026-12-24T22:00:00.000Z'],
        ['RetiredRule', 'Alerting', 'Pending', '2026-12-05T01:00:00.000Z'],
        ['DiskFull', 'Alerting', 'Normal', '2026-11-30T23:59:00.000Z'],
        ['BoxxyDown', 'Alerting', 'Normal', '2027-01-01T00:01:00.000Z'],
      ] as const;

      for (const [alertName, newState, prevState, at] of changes) {
        await seedGrafanaStateChange({ alertName, newState, prevState, time: Date.parse(at) });
      }

      const matchers = [
        { name: 'alertname', value: 'CronJobStale', isRegex: false, isEqual: true },
      ];

      await seedGrafanaSilence({
        matchers,
        comment: 'The restic repo moves to the new pool: https://github.com/zgeoff/cloud/pull/9',
        createdBy: 'owner',
        startsAt: '2026-12-28T00:00:00.000Z',
        endsAt: '2027-01-15T00:00:00.000Z',
      });

      await seedGrafanaSilence({
        matchers,
        comment: 'An old silence',
        createdBy: 'owner',
        startsAt: '2026-11-01T00:00:00.000Z',
        endsAt: '2026-11-20T00:00:00.000Z',
      });

      seedBackupPosts(2);

      const bugs = [
        'alert/CronJobStale/6f2c/2026-12-03T04:10:00.000Z',
        'alert/CronJobStale/6f2c/2026-12-19T04:10:00.000Z',
        'alert/CronJobStale/6f2c/2026-11-19T04:10:00.000Z',
        'red-main/zgeoff/hq/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/1/1',
      ];

      for (const key of bugs) {
        await fileBoxxyItem({ key, type: 'bug', title: key, body: '', fields: {} });
      }

      await endBoxxyItem('alert/CronJobStale/6f2c/2026-12-03T04:10:00.000Z');
    },
  };
}

test('it delivers the counts of the month that ended, each from its own place, once', async () => {
  const ctx = setupTest();

  await ctx.addDecember();

  ctx.startFeed();

  await ctx.waitForSleep();

  expect(ctx.delivered).toStrictEqual([
    {
      month: '2026-12',
      from: '2026-12-01T00:00:00.000Z',
      to: '2027-01-01T00:00:00.000Z',
      rules: [
        { alertname: 'BoxxyDown', folder: 'alert-path', acts: null, episodes: 1 },
        { alertname: 'CronJobStale', folder: 'cluster', acts: 'agent', episodes: 2 },
        { alertname: 'DiskFull', folder: 'host', acts: 'owner', episodes: 1 },
        { alertname: 'RetiredRule', folder: null, acts: null, episodes: 1 },
      ],
      historyCut: false,
      items: [{ alertname: 'CronJobStale', filed: 2, open: 1 }],
      silences: [
        {
          matchers: 'alertname="CronJobStale"',
          reason: 'The restic repo moves to the new pool: https://github.com/zgeoff/cloud/pull/9',
          createdBy: 'owner',
          startsAt: '2026-12-28T00:00:00.000Z',
          endsAt: '2027-01-15T00:00:00.000Z',
        },
      ],
      episodes: [
        { alertname: 'DiskFull', reach: 'owner', startsAt: '2026-12-10T12:00:00.000Z' },
        { alertname: 'BoxxyDown', reach: 'alert-path', startsAt: '2026-12-24T22:00:00.000Z' },
      ],
      backupPosts: 2,
    },
  ]);

  expect(ctx.logged).toStrictEqual([
    'alert feed: filed the review of 2026-12: alert-review/2026-12',
  ]);
});

test('it delivers nothing more for the month in a later hour, and the next month in its own', async () => {
  const ctx = setupTest('2027-01-31T23:30:00.000Z');

  ctx.startFeed();

  await ctx.waitForSleep();

  ctx.passHour();

  await ctx.waitForSleep();

  expect(ctx.delivered.map((review) => review.month)).toStrictEqual(['2026-12', '2027-01']);
  expect(ctx.filed).toStrictEqual(['alert-review/2026-12', 'alert-review/2027-01']);
});

test('it files nothing for a month whose review a feed that started again delivers again', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForSleep();

  ctx.startFeed();

  await waitFor(() => {
    expect(ctx.delivered).toHaveLength(2);
  });

  expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
});

test('it delivers nothing while a count fails to read, and delivers it the hour after it reads', async () => {
  const ctx = setupTest();

  seedBackupPosts({ failWith: 502 });

  ctx.startFeed();

  await ctx.waitForSleep();

  expect(ctx.delivered).toStrictEqual([]);

  expect(ctx.logged).toStrictEqual([
    "alert feed: can't count 2026-12 for its review, which the next hour tries again: Grafana answered 502 for /api/datasources/proxy/uid/prometheus/api/v1/query",
  ]);

  seedBackupPosts(0);

  ctx.passHour();

  await waitFor(() => {
    expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
  });
});

test('it counts a rule that fired from an earlier month, a recovery as one episode, and a 0 for an agent rule with no bug', async () => {
  const ctx = setupTest();

  await seedGrafanaRule({ name: 'CronJobStale', folder: 'cluster', labels: { acts: 'agent' } });
  await seedGrafanaRule({ name: 'PodCrashLooping', folder: 'cluster', labels: { acts: 'agent' } });

  const changes = [
    ['CronJobStale', 'Normal', 'Alerting', '2026-12-02T01:00:00.000Z'],
    ['PodCrashLooping', 'Alerting', 'Pending', '2026-12-05T01:00:00.000Z'],
    ['PodCrashLooping', 'Recovering', 'Alerting', '2026-12-05T02:00:00.000Z'],
    ['PodCrashLooping', 'Alerting', 'Recovering', '2026-12-05T02:01:00.000Z'],
  ] as const;

  for (const [alertName, newState, prevState, at] of changes) {
    await seedGrafanaStateChange({ alertName, newState, prevState, time: Date.parse(at) });
  }

  seedBackupPosts(null);

  ctx.startFeed();

  await ctx.waitForSleep();

  expect(ctx.delivered).toMatchObject([
    {
      rules: [
        { alertname: 'CronJobStale', episodes: 0 },
        { alertname: 'PodCrashLooping', episodes: 1 },
      ],
      items: [
        { alertname: 'CronJobStale', filed: 0, open: 0 },
        { alertname: 'PodCrashLooping', filed: 0, open: 0 },
      ],
      backupPosts: null,
    },
  ]);
});

test('it waits until 10 minutes into the month before it counts the month that ended', async () => {
  const ctx = setupTest('2027-01-01T00:05:00.000Z');

  ctx.startFeed();

  await ctx.waitForSleep();

  expect(ctx.delivered).toStrictEqual([]);

  ctx.passHour();

  await waitFor(() => {
    expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
  });
});

test('it delivers the month again in the next hour after boxxy refused it', async () => {
  const ctx = setupTest();

  ctx.refusals.push('no source takes the event');
  ctx.startFeed();

  await ctx.waitForSleep();

  expect(ctx.filed).toStrictEqual([]);

  ctx.passHour();

  await waitFor(() => {
    expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
  });

  expect(ctx.logged).toContain(
    'alert feed: boxxy refused the review of 2026-12, which the next hour tries again: no source takes the event',
  );
});
