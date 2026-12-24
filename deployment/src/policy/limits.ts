import { merge } from '@boxxy/github';
import { defineLimit } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { review } from '@zgeoff/boxxy-noslop';

export const limits = [
  // one at a time until the owner agrees to more
  defineLimit({ name: 'agent-sessions', max: 1, counts: { worker: atcSession } }),
  defineLimit({ name: 'reviews', max: 4, counts: { step: review } }),

  // a merge waiting on CI holds no session
  defineLimit({ name: 'merges', max: 20, counts: { step: merge } }),
];
