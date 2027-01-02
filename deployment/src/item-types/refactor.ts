import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildInput } from '../flows/build-input.ts';
import { buildRefactorFlow } from '../flows/build-refactor-flow.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const refactor = defineItemType({
  name: 'refactor',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildRefactorFlow,
});
