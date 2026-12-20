import { expect, test } from 'bun:test';
import type { z } from 'zod';
import { attendedDesignMessage, attendedPlanMessage } from './constants.ts';

function setupTest() {
  const designed = {
    outcome: 'designed',
    text: '# Design',
    location: null,
    acceptance: [],
    risks: [],
    parts: [],
    followUps: [],
    friction: [],
  };

  const dropped = { outcome: 'dropped', reason: 'Not needed.' };

  const part = {
    key: 'a',
    title: 'A',
    body: 'A',
    acceptance: [],
    blocks: [],
    blockedBy: [],
    repo: 'someone/else',
  };

  return { designed, dropped, part };
}

test.each<[string, z.ZodType, 'designed' | 'dropped']>([
  ['a design as the message', attendedDesignMessage, 'designed'],
  ['a dropped design as the message', attendedDesignMessage, 'dropped'],
  ['a design as the plan message', attendedPlanMessage, 'designed'],
  ['a dropped design as the plan message', attendedPlanMessage, 'dropped'],
])('it parses %s as it is', (_case, schema, which) => {
  const ctx = setupTest();
  const sample = ctx[which];

  expect(schema.parse(sample)).toStrictEqual(sample);
});

test.each<[string, 'text' | 'reason' | 'parts']>([
  ['a design with no text', 'text'],
  ['a dropped design with no reason', 'reason'],
  ['a design with a part in a repo boxxy does not manage', 'parts'],
])('it refuses %s', (_case, field) => {
  const ctx = setupTest();

  const samples = {
    text: { ...ctx.designed, text: undefined },
    reason: { outcome: 'dropped' },
    parts: { ...ctx.designed, parts: [ctx.part] },
  };

  const issues = attendedDesignMessage.safeParse(samples[field]).error?.issues ?? [];

  expect(issues.map((issue) => issue.path[0])).toContain(field);
});

test('it takes a dropped design that carries a leftover part that links the item, and keeps only the reason', () => {
  const sent = {
    outcome: 'dropped',
    reason: 'Not needed.',
    parts: [
      {
        key: 'a',
        title: 'A',
        body: 'A',
        acceptance: [],
        blocks: ['item'],
        blockedBy: [],
        repo: null,
      },
    ],
  };

  expect(attendedPlanMessage.parse(sent)).toStrictEqual({
    outcome: 'dropped',
    reason: 'Not needed.',
  });
});
