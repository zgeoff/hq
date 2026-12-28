import { expect, test } from 'bun:test';
import { buildMockAttemptReturned } from '../test-utils/build-mock-attempt-returned.ts';
import { parseEndedAttempt } from './parse-ended-attempt.ts';

test('it keeps a returned attempt stored with an old reason and no detail', () => {
  const { detail: _, ...fact } = buildMockAttemptReturned();
  const attempt = parseEndedAttempt('boxxy.attempt.returned', { ...fact, reason: 'usage-limit' });

  expect(attempt).toStrictEqual({
    sequence: 9,
    attemptID: 'att-0192',
    item: 'kettle-41',
    itemType: 'feature',
    step: 'build',
    runKey: 'build-1',
    number: 1,
    ended: 'returned',
    outcome: null,
    usage: 'unavailable',
    models: [],
    costUSD: null,
    costBasis: null,
    touched: [],
  });
});
