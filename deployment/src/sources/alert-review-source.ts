import { defineSource } from '@boxxy/kit';
import { monthlyReview } from '@zgeoff/boxxy-alert-feed';
import { renderReviewBody } from './render-review-body.ts';

// the repo whose rules the review rewrites
const rulesRepo = 'zgeoff/cloud';

// Files one review item for each month from the alert feed's `monthly-review` event, keyed by the
// month, so a repeat of a month files nothing.
export const alertReviewSource = defineSource({
  name: 'alert-review',
  on: monthlyReview,
  file: (fired) => {
    const payload = fired.payload;
    const key = `alert-review/${payload.month}`;

    if (fired.live.includes(key)) {
      return [];
    }

    return [
      {
        key,
        type: 'alert-review',
        title: `Review the alerts of ${payload.month}`,
        body: renderReviewBody(payload),
        fields: { repo: rulesRepo, month: payload.month },
      },
    ];
  },
});
