import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildImprovementFlow } from '../flows/build-improvement-flow.ts';
import { buildInput } from '../flows/build-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const improvement = defineItemType({
  name: 'improvement',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildImprovementFlow,
});
