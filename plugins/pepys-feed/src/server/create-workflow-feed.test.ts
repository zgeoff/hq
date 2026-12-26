import { expect, onTestFinished, test } from 'bun:test';
import type { Delivered, RunningFeed } from '@boxxy/kit/server';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { z } from 'zod';
import { buildWorkflowStatusMessage } from '../test-utils/build-workflow-status-message.ts';
import { startPepysStandIn } from '../test-utils/start-pepys-stand-in.ts';
import { watchHandledBytes } from '../test-utils/watch-handled-bytes.ts';
import { createWorkflowFeed } from './create-workflow-feed.ts';

// A pepys stand-in that pages one entry at a time, a fake clock, and a feed that reads the stand-in
// through the real `fetch`. A test seeds the stand-in, then starts the feed.
function setupTest() {
  const standIn = startPepysStandIn({ pageSize: 1 });
  const clock = createFakeClock({ startMs: Date.UTC(2026, 11, 1) });
  const delivered: unknown[] = [];
  const logged: string[] = [];
  const holds: Promise<Delivered>[] = [];
  let liveAnswered = 0;
  let liveBytesHandled = 0;
  const runIDOf = z.object({ runID: z.number() });
  const dueIn = () => (clock.readNextDueMs() ?? Number.POSITIVE_INFINITY) - clock.now();

  const feed = createWorkflowFeed({
    url: standIn.url,
    repos: ['wren/kite'],

    // counts each live read the feed got a 200 for, and each byte of them the feed has handled
    fetch: Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        const response = await fetch(input, init);

        const href = input instanceof Request ? input.url : input.toString();

        const url = new URL(href);

        if (url.searchParams.get('live') !== 'sse' || !response.ok) {
          return response;
        }

        liveAnswered += 1;

        return watchHandledBytes(response, (bytes) => {
          liveBytesHandled += bytes;
        });
      },
      { preconnect: fetch.preconnect },
    ),
    clock,
    log: (line) => {
      logged.push(line);
    },
  });

  const started: RunningFeed[] = [];

  onTestFinished(async () => {
    await Promise.all(started.map((running) => running.stop()));
    await standIn.stop();
  });

  return {
    standIn,
    clock,
    logged,
    startFeed: () => {
      const running = feed.start(async (payload) => {
        delivered.push(payload);

        const held = await holds.shift();

        return held ?? { kind: 'filed', items: [] };
      });

      started.push(running);

      return running;
    },
    holdNextDelivery: () => {
      const gate = Promise.withResolvers<Delivered>();

      holds.push(gate.promise);

      return gate.resolve;
    },
    runIDs: () => delivered.map((payload) => runIDOf.parse(payload).runID),
    waitForDelivered: (count: number) =>
      waitFor(() => {
        expect(delivered.length).toBeGreaterThanOrEqual(count);
      }),

    // the feed logs that it reached pepys once the live read answers, after the stand-in counts the
    // read and after a row reaches the tail, so a test waits for the line itself
    waitForLogged: (count: number) =>
      waitFor(() => {
        expect(logged).toHaveLength(count);
      }),

    // the stand-in counts a live read before the feed gets its answer and its bytes, so a test waits
    // for this before it drops the connection or moves the clock
    waitForLiveHandled: (total: number) =>
      waitFor(() => {
        expect({ answered: liveAnswered, bytes: liveBytesHandled }).toStrictEqual({
          answered: total,
          bytes: standIn.countLiveBytes(),
        });
      }),
    waitForLive: (count: number) =>
      waitFor(() => {
        expect(standIn.countLive()).toBe(count);
      }),

    // waits until the feed sleeps for a restart
    waitForRestartWait: () =>
      waitFor(() => {
        expect(dueIn()).toBeLessThanOrEqual(60_000);
      }),

    // waits until the feed sleeps for a restart, then lets that time pass
    passNextWait: async () => {
      await waitFor(() => {
        expect(dueIn()).toBeLessThanOrEqual(60_000);
      });

      clock.advance(dueIn());
    },

    // waits until the feed sleeps for this long, then lets the time pass
    passWait: async (delayMs: number) => {
      await waitFor(() => {
        expect(clock.readNextDueMs()).toBe(clock.now() + delayMs);
      });

      clock.advance(delayMs);
    },
  };
}

test('it delivers each failing row once it has read every page, and not a failure a later page ends', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([
    [buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 })],
    [buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 })],
    [
      buildWorkflowStatusMessage({
        workflowPath: 'a.yml',
        runID: 3,
        state: 'passing',
        operation: 'update',
      }),
    ],
  ]);

  ctx.startFeed();

  await ctx.waitForDelivered(1);
  await ctx.waitForLive(1);

  expect({
    runIDs: ctx.runIDs(),
    requests: ctx.standIn.requests,
  }).toStrictEqual({
    runIDs: [2],
    requests: [
      '/rpc/feeds/github_workflow_status',
      '/rpc/feeds/github_workflow_status/v2?offset=-1',
      '/rpc/feeds/github_workflow_status/v2?offset=0000000000000001',
      '/rpc/feeds/github_workflow_status/v2?offset=0000000000000002',
      '/rpc/feeds/github_workflow_status/v2?offset=0000000000000003&live=sse',
    ],
  });
});

test('it delivers a row that changes on the live connection, and ignores a link', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForLive(1);

  ctx.standIn.appendEntry([
    { type: 'link', key: '["a","b"]', headers: { operation: 'insert' } },
    buildWorkflowStatusMessage({ runID: 7 }),
  ]);

  await ctx.waitForDelivered(1);

  expect({ runIDs: ctx.runIDs(), logged: ctx.logged }).toStrictEqual({ runIDs: [7], logged: [] });
});

test('it keeps a quiet connection that gets a keep-alive', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForLiveHandled(1);

  ctx.clock.advance(100_000);
  ctx.standIn.sendKeepAlive();
  ctx.standIn.appendEntry([buildWorkflowStatusMessage({ runID: 8 })]);

  await ctx.waitForDelivered(1);

  ctx.clock.advance(100_000);

  expect({ live: ctx.standIn.countLive(), logged: ctx.logged }).toStrictEqual({
    live: 1,
    logged: [],
  });
});

test('it reads again from the start when the version changes, and delivers the new rows', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ runID: 1 })]]);
  ctx.startFeed();

  await ctx.waitForDelivered(1);
  await ctx.waitForLive(1);

  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 })]]);

  await ctx.passWait(1000);
  await ctx.waitForDelivered(2);

  expect({
    runIDs: ctx.runIDs(),
    consumerReads: ctx.standIn.requests.filter(
      (request) => request === '/rpc/feeds/github_workflow_status',
    ).length,
    logged: ctx.logged,
  }).toStrictEqual({ runIDs: [1, 2], consumerReads: 2, logged: [] });
});

test('it logs a dropped connection, reads again, and says when pepys is back', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForLiveHandled(1);
  await ctx.standIn.dropConnections();
  await ctx.waitForLogged(1);
  await ctx.passWait(1000);
  await ctx.waitForLogged(2);

  expect(ctx.logged).toStrictEqual([
    expect.stringContaining("pepys feed: can't reach pepys, which will be tried again: "),
    'pepys feed: reached pepys again',
  ]);
});

test('it goes on from its offset when pepys ends the live connection, and sends only what is new', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ runID: 1 })]]);
  ctx.startFeed();

  await ctx.waitForDelivered(1);
  await ctx.waitForLive(1);

  ctx.standIn.appendEntry([buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 })]);

  await ctx.waitForDelivered(2);

  ctx.standIn.endConnections();
  ctx.standIn.appendEntry([buildWorkflowStatusMessage({ workflowPath: 'c.yml', runID: 3 })]);

  const requestsBefore = ctx.standIn.requests.length;

  await ctx.passWait(1000);
  await ctx.waitForDelivered(3);

  expect({
    runIDs: ctx.runIDs(),
    requests: ctx.standIn.requests.slice(requestsBefore),
    logged: ctx.logged,
  }).toStrictEqual({
    runIDs: [1, 2, 3],
    requests: ['/rpc/feeds/github_workflow_status/v2?offset=0000000000000002&live=sse'],
    logged: [],
  });
});

test('it reads the new version from the start when the version changes between two connections', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForLive(1);

  ctx.standIn.endConnections();
  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ runID: 4 })]]);

  await ctx.passWait(1000);
  await ctx.passWait(1000);
  await ctx.waitForDelivered(1);

  expect({ runIDs: ctx.runIDs(), logged: ctx.logged }).toStrictEqual({ runIDs: [4], logged: [] });
});

test('it waits longer each time when pepys serves the pages and refuses each live read', async () => {
  const ctx = setupTest();

  ctx.standIn.answerLiveWith(503);
  ctx.startFeed();

  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.waitForRestartWait();

  expect({
    waits: ctx.clock.delays.filter((delayMs) => delayMs <= 60_000),
    logged: ctx.logged,
  }).toStrictEqual({
    waits: [1000, 2000, 4000, 8000],
    logged: [
      "pepys feed: can't reach pepys, which will be tried again: pepys answered 503 for the live read",
    ],
  });
});

test('it reads again when pepys sends no bytes for 2 minutes', async () => {
  const ctx = setupTest();

  ctx.startFeed();

  await ctx.waitForLiveHandled(1);

  ctx.clock.advance(119_999);

  expect({ live: ctx.standIn.countLive(), logged: ctx.logged }).toStrictEqual({
    live: 1,
    logged: [],
  });

  ctx.clock.advance(1);

  await ctx.waitForLive(0);
  await ctx.waitForLogged(1);
  await ctx.passWait(1000);
  await ctx.waitForLiveHandled(2);
  await ctx.waitForLogged(2);

  expect(ctx.logged).toStrictEqual([
    "pepys feed: can't reach pepys, which will be tried again: no bytes for 2 minutes",
    'pepys feed: reached pepys again',
  ]);
});

test.each([
  ['a consumer pepys has no feed for', 404],
  ['a consumer with no current version', 503],
])('it logs %s once, then every 10 minutes, and says when pepys is back', async (_name, status) => {
  const ctx = setupTest();

  ctx.standIn.answerConsumerWith(status);
  ctx.startFeed();

  await ctx.waitForLogged(1);

  while (ctx.clock.now() - Date.UTC(2026, 11, 1) < 540_000) {
    await ctx.passNextWait();
  }

  const beforeTenMinutes = [...ctx.logged];

  while (ctx.logged.length < 2) {
    await ctx.passNextWait();
  }

  const afterTenMinutes = ctx.clock.now() - Date.UTC(2026, 11, 1) >= 600_000;

  await ctx.waitForRestartWait();

  ctx.standIn.answerConsumerWith(null);

  await ctx.passNextWait();
  await ctx.waitForLogged(3);

  expect({
    beforeTenMinutes,
    afterTenMinutes,
    logged: ctx.logged,
  }).toStrictEqual({
    beforeTenMinutes: [
      `pepys feed: can't reach pepys, which will be tried again: pepys answered ${status} for the feed`,
    ],
    afterTenMinutes: true,
    logged: [
      `pepys feed: can't reach pepys, which will be tried again: pepys answered ${status} for the feed`,
      `pepys feed: can't reach pepys, which will be tried again: pepys answered ${status} for the feed`,
      'pepys feed: reached pepys again',
    ],
  });
});

test('it waits longer after each read in a row that fails, up to a minute', async () => {
  const ctx = setupTest();

  ctx.standIn.answerConsumerWith(503);
  ctx.startFeed();

  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();
  await ctx.passNextWait();

  expect(ctx.clock.delays.filter((delayMs) => delayMs <= 60_000).slice(0, 9)).toStrictEqual([
    1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000,
  ]);
});

test('it reads again after a 410, and after a 503 on a stream', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ runID: 1 })]]);
  ctx.standIn.answerStreamWith(410);
  ctx.startFeed();

  await ctx.passWait(1000);

  ctx.standIn.answerStreamWith(503);

  await ctx.waitForLogged(1);

  ctx.standIn.answerStreamWith(null);

  await ctx.passWait(2000);
  await ctx.waitForDelivered(1);
  await ctx.waitForLogged(2);

  expect({ runIDs: ctx.runIDs(), logged: ctx.logged }).toStrictEqual({
    runIDs: [1],
    logged: [
      "pepys feed: can't reach pepys, which will be tried again: pepys answered 503 for a page",
      'pepys feed: reached pepys again',
    ],
  });
});

test('it stops during a read: it ends the connection and delivers nothing more', async () => {
  const ctx = setupTest();
  const running = ctx.startFeed();

  await ctx.waitForLive(1);
  await running.stop();

  ctx.standIn.appendEntry([buildWorkflowStatusMessage({ runID: 1 })]);

  await ctx.waitForLive(0);

  expect({ runIDs: ctx.runIDs(), pending: ctx.clock.countPending() }).toStrictEqual({
    runIDs: [],
    pending: 0,
  });
});

test('it stops during a wait: it reads no more and leaves no timer', async () => {
  const ctx = setupTest();

  ctx.standIn.answerConsumerWith(503);

  const running = ctx.startFeed();

  await ctx.waitForRestartWait();

  const requestsBefore = ctx.standIn.requests.length;

  await running.stop();

  ctx.clock.advance(120_000);

  expect({
    requestsAfter: ctx.standIn.requests.length - requestsBefore,
    pending: ctx.clock.countPending(),
  }).toStrictEqual({ requestsAfter: 0, pending: 0 });
});

test('it stops during a delivery: it waits for the answer and delivers nothing after', async () => {
  const ctx = setupTest();
  const release = ctx.holdNextDelivery();

  ctx.standIn.swapVersion([
    [buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 })],
    [buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 })],
  ]);

  const running = ctx.startFeed();

  await ctx.waitForDelivered(1);

  let isStopped = false;

  const stopping = (async () => {
    await running.stop();

    isStopped = true;
  })();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(isStopped).toBe(false);

  release({ kind: 'retry', reason: 'later' });

  await stopping;

  ctx.clock.advance(3_600_000);

  expect({ runIDs: ctx.runIDs(), pending: ctx.clock.countPending() }).toStrictEqual({
    runIDs: [1],
    pending: 0,
  });
});

test('it delivers nothing after stop is called, even when the delivery in hand is answered at once', async () => {
  const ctx = setupTest();
  const release = ctx.holdNextDelivery();

  ctx.standIn.swapVersion([
    [buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 })],
    [buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 })],
    [buildWorkflowStatusMessage({ workflowPath: 'c.yml', runID: 3 })],
  ]);

  const running = ctx.startFeed();

  await ctx.waitForDelivered(1);

  const stopping = running.stop();

  release({ kind: 'retry', reason: 'later' });

  await stopping;

  expect(ctx.runIDs()).toStrictEqual([1]);
});

test('it starts the wait over after a live connection breaks', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([[buildWorkflowStatusMessage({ runID: 1 })]]);
  ctx.startFeed();

  const restartWaits = () => ctx.clock.delays.filter((delayMs) => delayMs <= 60_000);

  for (let count = 1; count <= 4; count += 1) {
    await ctx.waitForLiveHandled(count);
    await ctx.standIn.dropConnections();

    await waitFor(() => {
      expect(restartWaits()).toHaveLength(count);
    });

    ctx.clock.advance(60_000);
  }

  expect(restartWaits()).toStrictEqual([1000, 1000, 1000, 1000]);
});
