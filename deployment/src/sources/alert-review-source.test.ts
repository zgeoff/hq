import { expect, onTestFinished, test } from 'bun:test';
import type { Delivered } from '@boxxy/kit/server';
import { monthlyReview } from '@zgeoff/boxxy-alert-feed';
import { alertFeed } from '@zgeoff/boxxy-alert-feed/server';
import {
  boxxyURL,
  fileBoxxyItem,
  listLiveBoxxyItems,
  seedBoxxyToken,
} from '@zgeoff/boxxy-alert-feed/test-utils/boxxy-server-handlers';
import {
  grafanaURL,
  seedBackupPosts,
  seedGrafanaRule,
  seedGrafanaSilence,
  seedGrafanaStateChange,
  seedGrafanaToken,
} from '@zgeoff/boxxy-alert-feed/test-utils/grafana-handlers';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { alertReview } from '../item-types/alert-review.ts';
import { fireBuiltSource } from '../test-utils/fire-built-source.ts';
import { alertReviewSource } from './alert-review-source.ts';
import { renderReviewBody } from './render-review-body.ts';

// The source alone, and the alert feed's monthly-review feed of the server install on a fake clock
// early on the first of January, reading the Grafana stand-in. The feed's deliver runs the source as
// boxxy's dispatch does, filing each filing whose key the boxxy stand-in doesn't hold.
function setupTest() {
  const clock = createFakeClock({ startMs: Date.parse('2027-01-01T00:15:00.000Z') });
  const filed: string[] = [];

  // how many filings the source returned for each delivery, in turn
  const filingCounts: number[] = [];

  seedGrafanaToken('grafana-viewer');
  seedBoxxyToken('boxxy-feed', 'service:alert-feed');

  const server = alertFeed({
    grafana: { url: grafanaURL, token: 'grafana-viewer', prometheusUID: 'prometheus' },
    boxxy: { url: boxxyURL, token: 'boxxy-feed' },
    fetch,
    clock,
    log: () => {},
  });

  const deliver = async (payload: unknown): Promise<Delivered> => {
    const filings = alertReviewSource.file({
      at: new Date(clock.now()).toISOString(),
      live: listLiveBoxxyItems().filter((key) => key.startsWith('alert-review/')),
      payload: monthlyReview.payload.parse(payload),
    });

    filingCounts.push(filings.length);

    const items = await Promise.all(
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

    filed.push(...items.flat());

    return { kind: 'filed', items: items.flat() };
  };

  return {
    filed,
    filingCounts,
    startFeed: () => {
      const feed = server.feeds['monthly-review'];

      invariant(feed, 'the plug-in has no monthly-review feed');

      const running = feed.start(deliver);

      onTestFinished(() => running.stop());
    },
    review: monthlyReview.payload.parse({
      month: '2026-12',
      from: '2026-12-01T00:00:00.000Z',
      to: '2027-01-01T00:00:00.000Z',
      rules: [
        { alertname: 'BoxxyDown', folder: 'alert-path', acts: null, episodes: 1 },
        { alertname: 'CronJobStale', folder: 'cluster', acts: 'agent', episodes: 2 },
        { alertname: 'DiskFull', folder: 'host', acts: 'owner', episodes: 1 },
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
          renewed: false,
        },
      ],
      episodes: [
        { alertname: 'DiskFull', reach: 'owner', startsAt: '2026-12-10T12:00:00.000Z' },
        { alertname: 'BoxxyDown', reach: 'alert-path', startsAt: '2026-12-24T22:00:00.000Z' },
      ],
      backupPosts: 2,
    }),
  };
}

test('it files one review item for the month, in the rules repo, with the counts in its body', () => {
  const ctx = setupTest();
  const filings = alertReviewSource.file({ at: ctx.review.to, live: [], payload: ctx.review });

  expect(filings).toStrictEqual([
    {
      key: 'alert-review/2026-12',
      type: 'alert-review',
      title: 'Review the alerts of 2026-12',
      body: renderReviewBody(ctx.review),
      fields: { repo: 'zgeoff/cloud', month: '2026-12' },
    },
  ]);

  expect(alertReview.schema.safeParse(filings[0]?.fields).success).toBe(true);
});

test('it files nothing for a month whose review item is open', () => {
  const ctx = setupTest();

  expect(
    alertReviewSource.file({
      at: ctx.review.to,
      live: ['alert-review/2026-12'],
      payload: ctx.review,
    }),
  ).toStrictEqual([]);
});

test('it files one review item from the feed on the first of a month, and nothing on a repeat', async () => {
  const ctx = setupTest();

  await seedGrafanaRule({ name: 'DiskFull', folder: 'host', labels: { acts: 'owner' } });

  await seedGrafanaStateChange({
    alertName: 'DiskFull',
    newState: 'Alerting',
    prevState: 'Normal',
    time: Date.parse('2026-12-10T12:00:00.000Z'),
  });

  await seedGrafanaSilence({
    matchers: [{ name: 'alertname', value: 'DiskFull', isRegex: false, isEqual: true }],
    comment: 'The disk grows on Friday: https://github.com/zgeoff/cloud/pull/10',
    createdBy: 'owner',
    startsAt: '2026-12-11T00:00:00.000Z',
    endsAt: '2026-12-20T00:00:00.000Z',
  });

  seedBackupPosts(1);

  ctx.startFeed();

  await waitFor(() => {
    expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
  });

  ctx.startFeed();

  await waitFor(() => {
    expect(ctx.filingCounts).toStrictEqual([1, 0]);
  });

  expect(listLiveBoxxyItems()).toStrictEqual(['alert-review/2026-12']);
  expect(ctx.filed).toStrictEqual(['alert-review/2026-12']);
});

test('it files the review item from the deployment as the boxxy server builds it', async () => {
  const ctx = setupTest();

  const fired = await fireBuiltSource({
    source: 'alert-review',
    at: '2027-01-01T00:15:00.000Z',
    live: [],
    payload: ctx.review,
  });

  expect(fired).toMatchObject({
    kind: 'fired',
    result: {
      ok: true,
      value: [{ key: 'alert-review/2026-12', body: renderReviewBody(ctx.review) }],
    },
  });
});
