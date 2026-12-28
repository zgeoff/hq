import { defineWorker } from '@boxxy/kit';
import { z } from 'zod';

// Serves the `review` step by running noslop's review in an imp. noslop posts its review on the
// pull request, so the worker writes.
export const noslopImp = defineWorker({
  name: 'noslop-imp',
  settings: z.object({}),
  effects: 'write',
});
