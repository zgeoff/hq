import { expect, test } from 'bun:test';
import { pickReviewMonth } from './pick-review-month.ts';

test('it picks the month before the time, from its first instant to the start of the next, in UTC', () => {
  expect(pickReviewMonth(Date.parse('2027-01-01T00:05:00.000Z'))).toStrictEqual({
    month: '2026-12',
    fromMs: Date.parse('2026-12-01T00:00:00.000Z'),
    toMs: Date.parse('2027-01-01T00:00:00.000Z'),
  });
});

test('it picks the same month for every time in the next month', () => {
  expect(pickReviewMonth(Date.parse('2027-03-31T23:59:59.999Z')).month).toBe('2027-02');
});
