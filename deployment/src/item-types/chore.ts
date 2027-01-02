import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildChoreFlow } from '../flows/build-chore-flow.ts';
import { buildInput } from '../flows/build-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const chore = defineItemType({
  name: 'chore',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildChoreFlow,
});
