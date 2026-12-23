import { merge } from '@boxxy/github';
import { defineLimit } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { review } from '@zgeoff/boxxy-noslop';

export const limits = [
  // paused while the owner goes over the queue; he says when it runs again
  defineLimit({ name: 'agent-sessions', max: 0, counts: { worker: atcSession } }),
  defineLimit({ name: 'reviews', max: 4, counts: { step: review } }),

  // a merge waiting on CI holds no session
  defineLimit({ name: 'merges', max: 20, counts: { step: merge } }),
];
