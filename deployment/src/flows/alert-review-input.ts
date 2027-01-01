import { z } from 'zod';

export const alertReviewInput = z.object({
  // the repo whose rules the review rewrites
  repo: z.string(),

  // the month the review covers, as YYYY-MM
  month: z.string(),
});
