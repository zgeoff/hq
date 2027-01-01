import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { alertReviewFlow } from '../flows/alert-review-flow.ts';
import { alertReviewInput } from '../flows/alert-review-input.ts';

// `urgent` is read only by the pools, so no flow's input declares it.
export const alertReview = defineItemType({
  name: 'alert-review',
  schema: alertReviewInput.extend({ urgent: z.boolean().default(false) }),
  flow: alertReviewFlow,
});
