import type { Delivered } from '@boxxy/kit/server';
import { match } from 'ts-pattern';
import { pickReviewMonth } from './pick-review-month.ts';
import type { ReviewMonth } from './types.ts';

export interface ReviewState {
  // the month boxxy last took a review of
  readonly deliveredMonth: string | null;

  // the month the feed last tried to review and boxxy didn't take
  readonly pendingMonth: string | null;
}

export type ReviewStep =
  | { readonly kind: 'wait'; readonly dropped: string | null }
  | { readonly kind: 'count'; readonly month: ReviewMonth; readonly dropped: string | null };

// the alert feed files an episode's bug only after it has fired 2 minutes, so the review waits
// until every episode of the month that ended has had that long
const settleMs = 600_000;

// What the feed does on a look at the clock: count the month that ended last, or wait. `dropped`
// names a month the feed tried and never filed, which a new month has now replaced.
export function pickReviewStep(state: ReviewState, nowMs: number): ReviewStep {
  const month = pickReviewMonth(nowMs);

  const dropped =
    state.pendingMonth !== null && state.pendingMonth !== month.month ? state.pendingMonth : null;

  if (state.deliveredMonth === month.month || nowMs < month.toMs + settleMs) {
    return { kind: 'wait', dropped };
  }

  return { kind: 'count', month, dropped };
}

// The state after boxxy answers a delivery of the month: taken once filed, pending otherwise.
export function pickStateAfterDelivery(
  state: ReviewState,
  month: string,
  answer: Delivered,
): ReviewState {
  return match(answer)
    .with({ kind: 'filed' }, () => ({ deliveredMonth: month, pendingMonth: null }))
    .with({ kind: 'retry' }, { kind: 'refused' }, () => ({
      deliveredMonth: state.deliveredMonth,
      pendingMonth: month,
    }))
    .exhaustive();
}
