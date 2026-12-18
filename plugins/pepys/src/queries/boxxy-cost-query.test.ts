import { expect, onTestFinished, test } from 'bun:test';
import { buildMockAttemptReturned } from '../test-utils/build-mock-attempt-returned.ts';
import { buildMockAttemptSettled } from '../test-utils/build-mock-attempt-settled.ts';
import { buildMockItemFiled } from '../test-utils/build-mock-item-filed.ts';
import { buildMockModelUsage } from '../test-utils/build-mock-model-usage.ts';
import { createIngestStandIn } from '../test-utils/create-ingest-stand-in.ts';

async function setupTest() {
  const standIn = await createIngestStandIn({ token: 'pepys-token', fetch });

  onTestFinished(() => standIn[Symbol.asyncDispose]());

  return {
    standIn,
    sendFacts: (facts: readonly unknown[]) =>
      standIn.handleRequest(
        new Request('http://ingest.test/boxxy/facts', {
          method: 'POST',
          headers: { authorization: 'Bearer pepys-token' },
          body: JSON.stringify(facts),
        }),
      ),
  };
}

test("it answers an item's cost from its attempts, with an unavailable usage left unpriced", async () => {
  const ctx = await setupTest();

  await ctx.sendFacts([
    buildMockItemFiled({ sequence: 1, item: 'kettle-41' }),
    buildMockAttemptReturned({
      sequence: 2,
      item: 'kettle-41',
      at: '2026-11-11T05:00:00.000Z',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'build',
        key: 'build-1',
        attemptId: 'att-1',
        attempt: 1,
      },
      reason: 'usage-limit',
      usage: { kind: 'unavailable' },
    }),
    buildMockAttemptSettled({
      sequence: 3,
      item: 'kettle-41',
      at: '2026-11-11T06:00:00.000Z',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'build',
        key: 'build-1',
        attemptId: 'att-2',
        attempt: 2,
      },
      how: { kind: 'done', outcome: 'built' },
      usage: {
        kind: 'reported',
        models: [buildMockModelUsage({ model: 'model-large', inputTokens: 1000 })],
        cost: { usd: 0.4, basis: 'list-price' },
      },
    }),
    buildMockAttemptSettled({
      sequence: 4,
      item: 'kettle-41',
      at: '2026-11-11T07:00:00.000Z',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'review',
        key: 'review-1',
        attemptId: 'att-3',
        attempt: 1,
      },
      how: { kind: 'failed', cause: 'the review could not run' },
      value: null,
      usage: {
        kind: 'reported',
        models: [buildMockModelUsage({ model: 'model-large', inputTokens: 500 })],
        cost: { usd: 0.1, basis: 'list-price' },
      },
      touched: [],
    }),
    buildMockAttemptSettled({
      sequence: 5,
      item: 'teapot-7',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'build',
        key: 'build-1',
        attemptId: 'att-9',
        attempt: 1,
      },
    }),
  ]);

  const cost = await ctx.standIn.readCost('boxxy:item:kettle-41');

  expect(cost).toStrictEqual({
    entity: 'boxxy:item:kettle-41',
    attempts: [
      {
        attempt: 'boxxy:attempt:att-1',
        item: 'boxxy:item:kettle-41',
        itemType: 'feature',
        step: 'build',
        key: 'build-1',
        number: 1,
        ended: 'returned',
        outcome: null,
        at: '2026-11-11T05:00:00.000Z',
        usage: 'unavailable',
        costUSD: null,
        costBasis: null,
        models: [],
      },
      {
        attempt: 'boxxy:attempt:att-2',
        item: 'boxxy:item:kettle-41',
        itemType: 'feature',
        step: 'build',
        key: 'build-1',
        number: 2,
        ended: 'done',
        outcome: 'built',
        at: '2026-11-11T06:00:00.000Z',
        usage: 'reported',
        costUSD: 0.4,
        costBasis: 'list-price',
        models: [buildMockModelUsage({ model: 'model-large', inputTokens: 1000 })],
      },
      {
        attempt: 'boxxy:attempt:att-3',
        item: 'boxxy:item:kettle-41',
        itemType: 'feature',
        step: 'review',
        key: 'review-1',
        number: 1,
        ended: 'failed',
        outcome: null,
        at: '2026-11-11T07:00:00.000Z',
        usage: 'reported',
        costUSD: 0.1,
        costBasis: 'list-price',
        models: [buildMockModelUsage({ model: 'model-large', inputTokens: 500 })],
      },
    ],
    totals: {
      costUSD: 0.5,
      attemptsWithoutCost: 1,
      models: [buildMockModelUsage({ model: 'model-large', inputTokens: 1500, outputTokens: 200 })],
    },
  });
});

test("it answers a pull request's cost from every attempt that touched it, of any item", async () => {
  const ctx = await setupTest();

  await ctx.sendFacts([
    buildMockAttemptSettled({
      sequence: 1,
      item: 'kettle-41',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'build',
        key: 'build-1',
        attemptId: 'att-1',
        attempt: 1,
      },
      usage: { kind: 'reported', models: [], cost: { usd: 0.3, basis: 'charged' } },
      touched: ['github:pull_request:9001'],
    }),
    buildMockAttemptSettled({
      sequence: 2,
      item: 'fix-8',
      attempt: {
        itemType: 'bug',
        flow: 'fix',
        step: 'repair',
        key: 'repair-1',
        attemptId: 'att-2',
        attempt: 1,
      },
      usage: { kind: 'reported', models: [], cost: { usd: 0.2, basis: 'charged' } },
      touched: ['github:pull_request:9001', 'github:pull_request:9002'],
    }),
    buildMockAttemptSettled({
      sequence: 3,
      item: 'kettle-41',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'triage',
        key: 'triage-1',
        attemptId: 'att-3',
        attempt: 1,
      },
      usage: { kind: 'reported', models: [], cost: { usd: 5, basis: 'charged' } },
      touched: [],
    }),
  ]);

  const cost = await ctx.standIn.readCost('github:pull_request:9001');

  expect({
    attempts: cost.attempts.map((attempt) => attempt.attempt),
    costUSD: cost.totals.costUSD,
  }).toStrictEqual({
    attempts: ['boxxy:attempt:att-1', 'boxxy:attempt:att-2'],
    costUSD: 0.5,
  });
});

test('it counts a fact that boxxy sent again once', async () => {
  const ctx = await setupTest();

  const settled = buildMockAttemptSettled({
    sequence: 1,
    usage: { kind: 'reported', models: [], cost: { usd: 0.3, basis: 'charged' } },
  });

  await ctx.sendFacts([settled]);
  await ctx.sendFacts([settled, buildMockItemFiled({ sequence: 2 })]);

  const cost = await ctx.standIn.readCost('boxxy:item:kettle-41');

  expect({ attempts: cost.attempts.length, costUSD: cost.totals.costUSD }).toStrictEqual({
    attempts: 1,
    costUSD: 0.3,
  });
});

test('it counts an attempt with model calls and no price as without cost', async () => {
  const ctx = await setupTest();

  await ctx.sendFacts([
    buildMockAttemptSettled({
      sequence: 1,
      usage: {
        kind: 'reported',
        models: [buildMockModelUsage({ model: 'model-small', inputTokens: 10 })],
        cost: null,
      },
    }),
  ]);

  const cost = await ctx.standIn.readCost('boxxy:item:kettle-41');

  expect(cost.totals).toStrictEqual({
    costUSD: 0,
    attemptsWithoutCost: 1,
    models: [buildMockModelUsage({ model: 'model-small', inputTokens: 10 })],
  });
});

test("it orders the attempts by their facts' sequence, whatever their times say", async () => {
  const ctx = await setupTest();

  await ctx.sendFacts([
    buildMockAttemptSettled({
      sequence: 1,
      at: '2026-11-11T05:00:01.000Z',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'build',
        key: 'build-1',
        attemptId: 'att-2',
        attempt: 1,
      },
    }),
    buildMockAttemptSettled({
      sequence: 2,
      at: '2026-11-11T05:00:00.000Z',
      attempt: {
        itemType: 'feature',
        flow: 'build',
        step: 'review',
        key: 'review-1',
        attemptId: 'att-1',
        attempt: 1,
      },
    }),
  ]);

  const cost = await ctx.standIn.readCost('boxxy:item:kettle-41');

  expect(cost.attempts.map((attempt) => attempt.attempt)).toStrictEqual([
    'boxxy:attempt:att-2',
    'boxxy:attempt:att-1',
  ]);
});

test('it answers no attempts for an item pepys has no fact of', async () => {
  const ctx = await setupTest();
  const cost = await ctx.standIn.readCost('boxxy:item:unknown-1');

  expect(cost).toStrictEqual({
    entity: 'boxxy:item:unknown-1',
    attempts: [],
    totals: { costUSD: 0, attemptsWithoutCost: 0, models: [] },
  });
});
