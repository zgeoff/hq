import { expect, expectTypeOf, test } from 'bun:test';
import type { Fact } from '@boxxy/model';
import { parseFactEnvelope } from '@pepys/kit';
import type { boxxyFamilies } from './boxxy-families.ts';
import { readBoxxyFacts } from './read-boxxy-facts.ts';
import { buildMockAttemptSettled } from './test-utils/build-mock-attempt-settled.ts';
import { buildMockCallRefused } from './test-utils/build-mock-call-refused.ts';
import { buildMockFactOfEachType } from './test-utils/build-mock-fact-of-each-type.ts';
import { buildMockItemFiled } from './test-utils/build-mock-item-filed.ts';
import { buildMockVersionLoaded } from './test-utils/build-mock-version-loaded.ts';

function setupTest() {
  return {
    readFacts: (body: string) =>
      readBoxxyFacts(
        { headers: new Headers(), body: new TextEncoder().encode(body) },
        { name: 'boxxy' },
      ),
  };
}

test("it maps an attempt's fact to an envelope about the attempt, on the attempt stream", () => {
  const ctx = setupTest();
  const fact = buildMockAttemptSettled({ sequence: 31 });
  const received: unknown = ctx.readFacts(JSON.stringify([fact]));

  expect(received).toStrictEqual({
    kind: 'batch',
    batch: {
      facts: [
        {
          stream: 'facts.boxxy.attempt',
          fact: {
            id: expect.stringMatching(/^event:boxxy:31:[a-f0-9]{64}$/u),
            type: 'boxxy.attempt.settled',
            v: 1,
            api: 'boxxy/1',
            entity: 'boxxy:attempt:att-0193',
            at: '2026-11-11T05:10:00.000Z',
            payload: fact,
          },
          blobs: [],
        },
      ],
    },
  });
});

test.each([
  [
    'an item',
    buildMockItemFiled({ item: 'kettle-41' }),
    'facts.boxxy.item',
    'boxxy:item:kettle-41',
  ],
  [
    'a refused call about an item',
    buildMockCallRefused({ item: 'kettle-41' }),
    'facts.boxxy.item',
    'boxxy:item:kettle-41',
  ],
  [
    'a refused call about no item',
    buildMockCallRefused({ item: null, version: 'v-7f3a' }),
    'facts.boxxy.item',
    'boxxy:version:v-7f3a',
  ],
  [
    'a refused call about no item, before any version was live',
    buildMockCallRefused({ item: null, version: '' }),
    'facts.boxxy.item',
    'boxxy:version:none',
  ],
  [
    'a version',
    buildMockVersionLoaded({ version: 'v-7f3a' }),
    'facts.boxxy.version',
    'boxxy:version:v-7f3a',
  ],
])('it maps the fact of %s to its stream and entity', (_, fact, stream, entity) => {
  const ctx = setupTest();
  const received: unknown = ctx.readFacts(JSON.stringify([fact]));

  expect(received).toStrictEqual({
    kind: 'batch',
    batch: {
      facts: [
        {
          stream,
          fact: expect.objectContaining({ type: `boxxy.${fact.type}`, entity, payload: fact }),
          blobs: [],
        },
      ],
    },
  });
});

test("it builds envelopes that pass pepys's envelope check", () => {
  const ctx = setupTest();
  const facts = [buildMockItemFiled(), buildMockAttemptSettled(), buildMockVersionLoaded()];
  const received = ctx.readFacts(JSON.stringify(facts));
  const envelopes = received.kind === 'batch' ? received.batch.facts : [];

  expect(envelopes.map((pending) => parseFactEnvelope(pending.fact).ok)).toStrictEqual([
    true,
    true,
    true,
  ]);
});

test('it distinguishes two facts that reuse a sequence after a restore', () => {
  const ctx = setupTest();

  const first = ctx.readFacts(
    JSON.stringify([buildMockAttemptSettled({ sequence: 7, item: 'arch' })]),
  );

  const second = ctx.readFacts(
    JSON.stringify([buildMockAttemptSettled({ sequence: 7, item: 'gate' })]),
  );

  if (first.kind !== 'batch' || second.kind !== 'batch') {
    throw new Error('Both records must parse.');
  }

  expect(first.batch.facts[0]?.fact.id).not.toBe(second.batch.facts[0]?.fact.id);
});

test('it gives a resent fact the ID it had the first time', () => {
  const ctx = setupTest();
  const body = JSON.stringify([buildMockAttemptSettled({ sequence: 31 })]);
  const first = ctx.readFacts(body);
  const second = ctx.readFacts(body);

  expect(second).toStrictEqual(first);
});

test.each([
  ['item.filed', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['item.edited', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['item.held', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['item.ended', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['run.wanted', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['run.cancelled', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['run.retried', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['report.sent', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['message.received', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['call.refused', 'facts.boxxy.item', 'boxxy:item:kettle-41'],
  ['attempt.claimed', 'facts.boxxy.attempt', 'boxxy:attempt:att-0193'],
  ['attempt.started', 'facts.boxxy.attempt', 'boxxy:attempt:att-0193'],
  ['attempt.returned', 'facts.boxxy.attempt', 'boxxy:attempt:att-0193'],
  ['attempt.settled', 'facts.boxxy.attempt', 'boxxy:attempt:att-0193'],
  ['decision.recorded', 'facts.boxxy.attempt', 'boxxy:attempt:att-0193'],
  ['version.loaded', 'facts.boxxy.version', 'boxxy:version:v-7f3a'],
  ['draft.put', 'facts.boxxy.version', 'boxxy:version:v-7f3a'],
  ['draft.expired', 'facts.boxxy.version', 'boxxy:version:v-7f3a'],
] as const)('it maps a %s fact to %s, about %s', (type, stream, entity) => {
  const ctx = setupTest();
  const fact = buildMockFactOfEachType()[type];
  const received: unknown = ctx.readFacts(JSON.stringify([fact]));

  expect(received).toStrictEqual({
    kind: 'batch',
    batch: {
      facts: [
        {
          stream,
          fact: expect.objectContaining({ type: `boxxy.${type}`, entity, payload: fact }),
          blobs: [],
        },
      ],
    },
  });
});

test('it puts every boxxy fact type in one family', () => {
  type Families = typeof boxxyFamilies;

  type FamilyType = { [Name in keyof Families]: keyof Families[Name]['types'] }[keyof Families];

  expectTypeOf<FamilyType>().toEqualTypeOf<`boxxy.${Fact['type']}`>();
});

test.each([
  ['a body that is not JSON', '{', 400, 'the body is not JSON'],
  ['a body that is not a list', '{"facts":[]}', 422, 'the body is not a list of facts'],
])('it refuses %s', (_, body, status, reason) => {
  const ctx = setupTest();
  const received: unknown = ctx.readFacts(body);

  expect(received).toStrictEqual({ kind: 'refused', status, reason });
});

test('it refuses the batch when one fact is not a boxxy fact', () => {
  const ctx = setupTest();
  const body = JSON.stringify([buildMockItemFiled(), { type: 'item.painted', sequence: 2 }]);
  const received: unknown = ctx.readFacts(body);

  expect(received).toStrictEqual({
    kind: 'refused',
    status: 422,
    reason: expect.stringMatching(/^fact 1: /u),
  });
});
