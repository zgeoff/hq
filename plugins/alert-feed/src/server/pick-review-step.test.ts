import { expect, test } from 'bun:test';
import { pickReviewStep, pickStateAfterDelivery } from './pick-review-step.ts';

// the month the steps count when they look in January
function setupTest() {
  return {
    december: {
      month: '2026-12',
      fromMs: Date.parse('2026-12-01T00:00:00.000Z'),
      toMs: Date.parse('2027-01-01T00:00:00.000Z'),
    },
  };
}

test('it waits until 10 minutes after the month ended, and counts it from then', () => {
  const ctx = setupTest();
  const state = { deliveredMonth: null, pendingMonth: null };

  expect({
    before: pickReviewStep(state, Date.parse('2027-01-01T00:09:59.999Z')),
    at: pickReviewStep(state, Date.parse('2027-01-01T00:10:00.000Z')),
  }).toStrictEqual({
    before: { kind: 'wait', dropped: null },
    at: { kind: 'count', month: ctx.december, dropped: null },
  });
});

test('it waits for a month boxxy took', () => {
  const state = { deliveredMonth: '2026-12', pendingMonth: null };

  expect(pickReviewStep(state, Date.parse('2027-01-20T00:00:00.000Z'))).toStrictEqual({
    kind: 'wait',
    dropped: null,
  });
});

test('it names a pending month that a new month replaced', () => {
  const ctx = setupTest();
  const state = { deliveredMonth: null, pendingMonth: '2026-11' };

  expect(pickReviewStep(state, Date.parse('2027-01-01T00:30:00.000Z'))).toStrictEqual({
    kind: 'count',
    month: ctx.december,
    dropped: '2026-11',
  });
});

test('it marks the month taken once filed, and pending after a retry or a refusal', () => {
  const state = { deliveredMonth: '2026-11', pendingMonth: null };

  expect({
    filed: pickStateAfterDelivery(state, '2026-12', { kind: 'filed', items: [] }),
    retry: pickStateAfterDelivery(state, '2026-12', { kind: 'retry', reason: 'busy' }),
    refused: pickStateAfterDelivery(state, '2026-12', { kind: 'refused', reason: 'no source' }),
  }).toStrictEqual({
    filed: { deliveredMonth: '2026-12', pendingMonth: null },
    retry: { deliveredMonth: '2026-11', pendingMonth: '2026-12' },
    refused: { deliveredMonth: '2026-11', pendingMonth: '2026-12' },
  });
});
