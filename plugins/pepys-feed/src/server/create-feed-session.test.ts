import { expect, test } from 'bun:test';
import type { Delivered } from '@boxxy/kit/server';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { z } from 'zod';
import { buildWorkflowStatusMessage } from '../test-utils/build-workflow-status-message.ts';
import { createFeedSession } from './create-feed-session.ts';

function setupTest(repos: readonly string[] = ['wren/kite']) {
  const clock = createFakeClock({ startMs: Date.UTC(2026, 11, 1) });
  const delivered: unknown[] = [];
  const logged: string[] = [];
  const answers: Delivered[] = [];
  const holds: Promise<void>[] = [];

  const refusedLogged = new Map<string, string>();

  const runIDOf = z.object({ runID: z.number() });

  const session = createFeedSession({
    repos,
    clock,
    log: (line) => {
      logged.push(line);
    },
    refusedLogged,
    signal: new AbortController().signal,
    deliver: async (payload) => {
      delivered.push(payload);

      await holds.shift();

      return answers.shift() ?? { kind: 'filed', items: [] };
    },
  });

  return {
    clock,
    session,
    delivered,
    logged,
    answerNext: (answer: Delivered) => {
      answers.push(answer);
    },

    // makes the next delivery wait, and returns what lets it go on
    holdNextDelivery: () => {
      const gate = Promise.withResolvers<void>();

      holds.push(gate.promise);

      return gate.resolve;
    },
    waitForDelivered: (count: number) =>
      waitFor(() => {
        expect(delivered.length).toBeGreaterThanOrEqual(count);
      }),
    runIDs: () => delivered.map((payload) => runIDOf.parse(payload).runID),
  };
}

test('it delivers nothing before the tail', async () => {
  const ctx = setupTest();

  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 1 })]);
  ctx.session.reachTail();

  await ctx.waitForDelivered(1);

  expect(ctx.runIDs()).toStrictEqual([1]);
});

test('it never delivers a failure that a later entry before the tail ends', async () => {
  const ctx = setupTest();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
    buildWorkflowStatusMessage({
      workflowPath: 'a.yml',
      runID: 3,
      state: 'passing',
      operation: 'update',
    }),
  ]);

  ctx.session.reachTail();

  await ctx.waitForDelivered(1);

  expect(ctx.runIDs()).toStrictEqual([2]);
});

test('it delivers each failing row at the tail, in the order the feed gave them', async () => {
  const ctx = setupTest();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2, event: 'schedule' }),
    buildWorkflowStatusMessage({ workflowPath: 'c.yml', runID: 3 }),
  ]);

  ctx.session.reachTail();

  await ctx.waitForDelivered(3);

  expect(ctx.runIDs()).toStrictEqual([1, 2, 3]);
});

test('it delivers a failing row when it changes after the tail', async () => {
  const ctx = setupTest();

  ctx.session.reachTail();
  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 4 })]);

  await ctx.waitForDelivered(1);

  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 5, operation: 'update' })]);

  await ctx.waitForDelivered(2);

  expect(ctx.runIDs()).toStrictEqual([4, 5]);
});

test('it does not deliver a row that passes', async () => {
  const ctx = setupTest();

  ctx.session.reachTail();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', state: 'passing', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  await ctx.waitForDelivered(1);

  expect(ctx.runIDs()).toStrictEqual([2]);
});

test('it delivers every failing row again each hour, and stops when the row passes', async () => {
  const ctx = setupTest();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  ctx.session.reachTail();

  await ctx.waitForDelivered(2);

  ctx.clock.advance(3_600_000);

  await ctx.waitForDelivered(4);

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({
      workflowPath: 'a.yml',
      runID: 3,
      state: 'passing',
      operation: 'update',
    }),
  ]);

  ctx.clock.advance(3_600_000);

  await ctx.waitForDelivered(5);

  expect(ctx.runIDs()).toStrictEqual([1, 2, 1, 2, 2]);
});

test('it delivers a row a minute after a retry, as the row is then', async () => {
  const ctx = setupTest();

  ctx.answerNext({ kind: 'retry', reason: 'no live version' });
  ctx.session.reachTail();
  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 1 })]);

  await ctx.waitForDelivered(1);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 2, operation: 'update' })]);

  await ctx.waitForDelivered(2);

  ctx.clock.advance(59_999);

  expect(ctx.runIDs()).toStrictEqual([1, 2]);

  ctx.clock.advance(1);

  await ctx.waitForDelivered(3);

  expect({ runIDs: ctx.runIDs(), logged: ctx.logged }).toStrictEqual({
    runIDs: [1, 2, 2],
    logged: [
      'pepys feed: boxxy asked for wren/kite .github/workflows/main.yml, run 1 again in a minute: no live version',
    ],
  });
});

test('it drops a retried row that passes before the minute is up', async () => {
  const ctx = setupTest();

  ctx.answerNext({ kind: 'retry', reason: 'the store is busy' });
  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 1 })]);
  ctx.session.reachTail();

  await ctx.waitForDelivered(1);

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ runID: 2, state: 'passing', operation: 'update' }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 3 }),
  ]);

  await ctx.waitForDelivered(2);

  ctx.clock.advance(60_000);
  ctx.session.applyMessages([buildWorkflowStatusMessage({ workflowPath: 'c.yml', runID: 4 })]);

  await ctx.waitForDelivered(3);

  expect(ctx.runIDs()).toStrictEqual([1, 3, 4]);
});

test('it logs a refusal once for a row state, and logs again when the row changes', async () => {
  const ctx = setupTest();

  ctx.answerNext({ kind: 'refused', reason: 'the payload failed its schema' });
  ctx.answerNext({ kind: 'refused', reason: 'the payload failed its schema' });
  ctx.answerNext({ kind: 'refused', reason: 'the payload failed its schema' });
  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 1 })]);
  ctx.session.reachTail();

  await ctx.waitForDelivered(1);

  ctx.clock.advance(3_600_000);

  await ctx.waitForDelivered(2);

  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 2, operation: 'update' })]);

  await ctx.waitForDelivered(3);

  expect(ctx.logged).toStrictEqual([
    'pepys feed: boxxy refused wren/kite .github/workflows/main.yml, run 1: the payload failed its schema',
    'pepys feed: boxxy refused wren/kite .github/workflows/main.yml, run 2: the payload failed its schema',
  ]);
});

test('it carries on to the next row after a refusal', async () => {
  const ctx = setupTest();

  ctx.answerNext({ kind: 'refused', reason: 'no' });

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  ctx.session.reachTail();

  await ctx.waitForDelivered(2);

  expect(ctx.runIDs()).toStrictEqual([1, 2]);
});

test('it delivers nothing for a repo outside the list', async () => {
  const ctx = setupTest(['wren/kite']);

  ctx.session.reachTail();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ repository: 'wren/kettle', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  await ctx.waitForDelivered(1);

  expect(ctx.runIDs()).toStrictEqual([2]);
});

test('it logs a malformed row without its values, and carries on', async () => {
  const ctx = setupTest();

  ctx.session.reachTail();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ columns: { run_id: 'a secret value' } }),
    { type: 'link', key: '["x"]', headers: { operation: 'insert' } },
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  await ctx.waitForDelivered(1);

  expect({ runIDs: ctx.runIDs(), logged: ctx.logged }).toStrictEqual({
    runIDs: [2],
    logged: [
      'pepys feed: skipped a row that did not parse, key ["github:workflow_status:902:push:.github/workflows/main.yml"]',
    ],
  });
});

test('it sends the newest state of a row that changed during a slow delivery', async () => {
  const ctx = setupTest();
  const release = ctx.holdNextDelivery();

  ctx.session.reachTail();
  ctx.session.applyMessages([buildWorkflowStatusMessage({ runID: 1 })]);

  await ctx.waitForDelivered(1);

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ runID: 2, operation: 'update' }),
    buildWorkflowStatusMessage({ runID: 3, operation: 'update' }),
  ]);

  release();

  await ctx.waitForDelivered(2);

  expect(ctx.runIDs()).toStrictEqual([1, 3]);
});

test('it waits for the delivery in hand on close, and delivers nothing after', async () => {
  const ctx = setupTest();
  const release = ctx.holdNextDelivery();

  ctx.answerNext({ kind: 'retry', reason: 'later' });
  ctx.session.reachTail();

  ctx.session.applyMessages([
    buildWorkflowStatusMessage({ workflowPath: 'a.yml', runID: 1 }),
    buildWorkflowStatusMessage({ workflowPath: 'b.yml', runID: 2 }),
  ]);

  await ctx.waitForDelivered(1);

  const closing = ctx.session.close();

  release();

  await closing;

  ctx.clock.advance(3_600_000);

  expect({ runIDs: ctx.runIDs(), pending: ctx.clock.countPending() }).toStrictEqual({
    runIDs: [1],
    pending: 0,
  });
});
