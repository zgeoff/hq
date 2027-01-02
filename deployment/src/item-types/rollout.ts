import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { rolloutFlow } from '../flows/rollout-flow.ts';
import { rolloutInput } from '../flows/rollout-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const rollout = defineItemType({
  name: 'rollout',
  schema: rolloutInput.extend({ urgent: z.boolean().default(false) }),
  flow: rolloutFlow,
});
