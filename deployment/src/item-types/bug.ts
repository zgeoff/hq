import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildBugFlow } from '../flows/build-bug-flow.ts';
import { buildInput } from '../flows/build-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const bug = defineItemType({
  name: 'bug',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildBugFlow,
});
