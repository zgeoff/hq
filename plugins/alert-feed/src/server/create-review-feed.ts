import type { Delivered, Feed } from '@boxxy/kit/server';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { createBoxxyItems } from './create-boxxy-items.ts';
import type { BoxxyItems } from './create-boxxy-items.ts';
import { pickReviewMonth } from './pick-review-month.ts';
import { readMonthCounts } from './read-month-counts.ts';
import type { AlertFeedConfig } from './types.ts';

// The feed of `monthly-review`. boxxy fires no schedule, so the feed keeps its own: it looks each
// hour, and delivers the counts of the month that ended last once it can read them all. A restart
// delivers that month again, and the source's key files nothing twice.
export function createReviewFeed(config: AlertFeedConfig): Feed {
  return {
    start: (deliver) => {
      const stopped = new AbortController();

      const running = runReviewLoop({
        config,
        boxxy: createBoxxyItems(config),
        deliver,
        signal: stopped.signal,
        deliveredMonth: null,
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

interface ReviewRun {
  readonly config: AlertFeedConfig;
  readonly boxxy: BoxxyItems;
  readonly deliver: (payload: unknown) => Promise<Delivered>;
  readonly signal: AbortSignal;

  // the month boxxy last took a review of, which the feed delivers no more
  deliveredMonth: string | null;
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

const settleMs = 600_000;

async function lookForReview(run: ReviewRun): Promise<void> {
  const nowMs = run.config.clock.now();
  const month = pickReviewMonth(nowMs);

  // the alert feed files an episode's bug only after it has fired 2 minutes, so the review waits
  // until every episode of the month that ended has had that long
  if (run.deliveredMonth === month.month || nowMs < month.toMs + settleMs) {
    return;
  }

  const counts = await readMonthCounts(run.config, run.boxxy, month, run.signal);

  if (run.signal.aborted) {
    return;
  }

  if (counts.kind === 'failed') {
    run.config.log(
      `alert feed: can't count ${month.month} for its review, which the next hour tries again: ${counts.reason}`,
    );

    return;
  }

  const answer = await run.deliver(counts.payload);

  match(answer)
    .with({ kind: 'filed' }, (filed) => {
      run.deliveredMonth = month.month;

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
