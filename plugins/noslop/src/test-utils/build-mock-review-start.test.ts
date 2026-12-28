import { expect, test } from 'bun:test';
import { review } from '../review.ts';
import { buildMockReviewStart } from './build-mock-review-start.ts';

test('it builds a start request whose input the review step parses as it is', () => {
  const request = buildMockReviewStart();

  expect(review.input.parse(request.input)).toStrictEqual(
    expect.objectContaining({ head: '2222222222222222222222222222222222222222' }),
  );
});

test('it replaces its own fields with the overrides', () => {
  const request = buildMockReviewStart({ attemptId: 'attempt-2' });

  expect(request.attemptId).toBe('attempt-2');
});
