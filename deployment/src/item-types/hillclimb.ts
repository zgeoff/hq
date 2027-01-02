import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildHillclimbFlow } from '../flows/build-hillclimb-flow.ts';
import { buildInput } from '../flows/build-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const hillclimb = defineItemType({
  name: 'hillclimb',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildHillclimbFlow,
});
