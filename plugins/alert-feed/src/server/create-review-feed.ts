import type { Delivered, Feed } from '@boxxy/kit/server';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { BoxxyItems } from './create-boxxy-items.ts';
import { pickReviewStep, pickStateAfterDelivery } from './pick-review-step.ts';
import type { ReviewState } from './pick-review-step.ts';
import { readMonthCounts } from './read-month-counts.ts';
import type { AlertFeedConfig, GrafanaMonthReader, ReviewMonth } from './types.ts';

export interface ReviewFeedParts {
  readonly config: AlertFeedConfig;
  readonly grafana: GrafanaMonthReader;
  readonly boxxy: BoxxyItems;
}

// The feed of `monthly-review`. boxxy fires no schedule, so the feed keeps its own: it looks each
// hour, and delivers the counts of the month that ended last once it can read them all. A restart
// delivers that month again, and the source's key files nothing twice.
export function createReviewFeed(parts: ReviewFeedParts): Feed {
  return {
    start: (deliver) => {
      const stopped = new AbortController();

      const running = runReviewLoop({
        ...parts,
        deliver,
        signal: stopped.signal,
        state: { deliveredMonth: null, pendingMonth: null },
      });

      return {
        stop: async () => {
          stopped.abort();

          await running;
        },
      };
    },
  };
}

interface ReviewRun extends ReviewFeedParts {
  readonly deliver: (payload: unknown) => Promise<Delivered>;
  readonly signal: AbortSignal;
  state: ReviewState;
}

export const reviewIntervalMs = 3_600_000;

async function runReviewLoop(run: ReviewRun): Promise<void> {
  while (!run.signal.aborted) {
    const looked = await toSettledResult(lookForReview(run));

    if (run.signal.aborted) {
      return;
    }

    if (looked.status === 'rejected') {
      run.config.log(
        `alert feed: the monthly review failed, which the next hour tries again: ${String(looked.reason)}`,
      );
    }

    await run.config.clock.sleep(reviewIntervalMs, run.signal);
  }
}

async function lookForReview(run: ReviewRun): Promise<void> {
  const step = pickReviewStep(run.state, run.config.clock.now());

  if (step.dropped !== null) {
    run.config.log(
      `alert feed: the review of ${step.dropped} was never filed, and the feed moves on to a later month`,
    );

    run.state = { deliveredMonth: run.state.deliveredMonth, pendingMonth: null };
  }

  if (step.kind === 'wait') {
    return;
  }

  const counts = await readMonthCounts(run.grafana, run.boxxy, step.month, run.signal);

  if (run.signal.aborted) {
    return;
  }

  if (counts.kind === 'failed') {
    run.state = { deliveredMonth: run.state.deliveredMonth, pendingMonth: step.month.month };

    run.config.log(
      `alert feed: can't count ${step.month.month} for its review, which the next hour tries again: ${counts.reason}`,
    );

    return;
  }

  const answer = await run.deliver(counts.payload);

  run.state = pickStateAfterDelivery(run.state, step.month.month, answer);

  logAnswer(run, step.month, answer);
}

function logAnswer(run: ReviewRun, month: ReviewMonth, answer: Delivered): void {
  match(answer)
    .with({ kind: 'filed' }, (filed) => {
      for (const item of filed.items) {
        run.config.log(`alert feed: filed the review of ${month.month}: ${item}`);
      }
    })
    .with({ kind: 'retry' }, (retry) => {
      run.config.log(
        `alert feed: boxxy takes the review of ${month.month} in a later hour: ${retry.reason}`,
      );
    })
    .with({ kind: 'refused' }, (refused) => {
      run.config.log(
        `alert feed: boxxy refused the review of ${month.month}, which the next hour tries again: ${refused.reason}`,
      );
    })
    .exhaustive();
}
