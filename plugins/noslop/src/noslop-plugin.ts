import { definePlugin } from '@boxxy/kit';
import { noslopImp } from './noslop-imp.ts';
import { review } from './review.ts';

export const noslopPlugin = definePlugin({
  name: 'boxxy-noslop',
  steps: [review],
  workers: [noslopImp],
});
