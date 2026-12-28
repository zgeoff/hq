import { defineRecipe } from '@boxxy/kit';
import { noslopImp, review } from '@zgeoff/boxxy-noslop';

export const reviewNoslopV2 = defineRecipe(review, {
  name: 'review-noslop-v2',
  worker: noslopImp,
  settings: {},
  attempts: 2,
  again: ['failed'],
  timeoutMinutes: 45,
});
