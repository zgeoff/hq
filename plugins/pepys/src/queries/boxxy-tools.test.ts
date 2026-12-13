import { expect, onTestFinished, test } from 'bun:test';
import { entityIDSchema } from '@pepys/kit';
import { createTestStore } from '@pepys/testing';
import { boxxySource } from '../boxxy-source.ts';
import { pepysPlugin } from '../pepys-plugin.ts';
import { buildMockAttemptReturned } from '../test-utils/build-mock-attempt-returned.ts';
import { buildMockAttemptSettled } from '../test-utils/build-mock-attempt-settled.ts';
import { boxxyTools } from './boxxy-tools.ts';

async function setupTest() {
  const store = await createTestStore({ plugins: [pepysPlugin] });

  onTestFinished(() => store[Symbol.asyncDispose]());

  const returned = buildMockAttemptReturned({ item: 'jetty-42' });
  const settled = buildMockAttemptSettled({ item: 'jetty-42' });

  await store.apply(boxxySource, [
    {
      type: 'boxxy.attempt.returned',
      event: 'nine',
      entity: 'boxxy:attempt:att-0192',
      at: returned.at,
      payload: returned,
    },
    {
      type: 'boxxy.attempt.settled',
      event: 'twelve',
      entity: 'boxxy:attempt:att-0193',
      at: settled.at,
      payload: settled,
    },
  ]);

  const [cost, timeline, compare] = boxxyTools;
  const entity = entityIDSchema.parse('boxxy:item:jetty-42');

  return {
    store,
    compare,
    readCost: () =>
      store.reader.withConsumers(cost.reads, (db) =>
        cost.handler({ db, input: { entity, limit: 1 }, after: undefined }),
      ),
    readTimeline: (after: string) =>
      store.reader.withConsumers(timeline.reads, (db) =>
        timeline.handler({
          db,
          input: { entity, limit: 1 },
          after: [returned.sequence, entityIDSchema.parse(after)],
        }),
      ),
    readRanking: (until: string) =>
      store.reader.withConsumers(compare.reads, (db) =>
        compare.handler({
          db,
          input: { from: '2026-11-11T05:00:00Z', until, rankBy: 'knownCost', limit: 1 },
          after: undefined,
        }),
      ),
  };
}

test('it separates estimates from charges and counts unpriced attempts', async () => {
  const ctx = await setupTest();
  const result = await ctx.readCost();

  expect(result).toMatchObject({
    ok: true,
    value: {
      output: { chargedUSD: 0, listPriceUSD: 0.42, attempts: 2, attemptsWithoutCost: 1 },
      total: 1,
    },
  });
});

test('it resumes a timeline after the last attempt in completion order', async () => {
  const ctx = await setupTest();
  const result = await ctx.readTimeline('boxxy:attempt:att-0192');

  expect(result).toMatchObject({
    ok: true,
    value: { total: 2, rows: [{ item: { attempt: 'boxxy:attempt:att-0193', ended: 'done' } }] },
  });
});

test('it excludes attempts that ended at the exclusive end of the period', async () => {
  const ctx = await setupTest();
  const result = await ctx.readRanking('2026-11-11T05:10:00Z');

  expect(result).toMatchObject({
    ok: true,
    value: {
      total: 1,
      rows: [{ item: { item: 'boxxy:item:jetty-42', attempts: 1, attemptsWithoutCost: 1 } }],
    },
  });
});

test('it uses item IDs to break ties between equivalent prices and resumes with the score and ID', async () => {
  const ctx = await setupTest();

  const charges = [
    ['spruce', 0.1],
    ['spruce', 0.2],
    ['elm', 0.3],
  ] as const;

  for (const [index, [item, usd]] of charges.entries()) {
    const at = '2026-12-01T08:00:00Z';
    const attemptId = `crown-${index}`;

    const payload = buildMockAttemptSettled({
      sequence: index + 50,
      item,
      at,
      attempt: { ...buildMockAttemptSettled().attempt, attemptId },
      usage: { kind: 'reported', models: [], cost: { basis: 'charged', usd } },
    });

    await ctx.store.apply(boxxySource, [
      {
        type: 'boxxy.attempt.settled',
        event: attemptId,
        entity: `boxxy:attempt:${attemptId}`,
        at,
        payload,
      },
    ]);
  }

  const input = {
    from: '2026-12-01T08:00:00Z',
    until: '2026-12-01T08:00:00.0001Z',
    rankBy: 'knownCost',
    limit: 1,
  } as const;

  const first = await ctx.store.reader.withConsumers(ctx.compare.reads, (db) =>
    ctx.compare.handler({ db, input, after: undefined }),
  );

  expect(first).toMatchObject({
    ok: true,
    value: {
      total: 2,
      rows: [{ key: [0.3, 'boxxy:item:elm'] }, { key: [0.3, 'boxxy:item:spruce'] }],
    },
  });

  if (!first.ok) {
    throw new Error('Missing comparison page');
  }

  const after = ctx.compare.page.key.parse(first.value.rows[0]?.key);

  const next = await ctx.store.reader.withConsumers(ctx.compare.reads, (db) =>
    ctx.compare.handler({ db, input, after }),
  );

  expect(next).toMatchObject({
    ok: true,
    value: { total: 2, rows: [{ key: [0.3, 'boxxy:item:spruce'] }] },
  });
});
