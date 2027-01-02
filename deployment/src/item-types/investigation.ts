import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildInput } from '../flows/build-input.ts';
import { designOnlyFlow } from '../flows/design-only-flow.ts';

// Triage files an `investigation` item with the build flow's fields. Only the pools read this type's
// `urgent`, so its flow's input doesn't declare it.
export const investigation = defineItemType({
  name: 'investigation',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: designOnlyFlow,
});
