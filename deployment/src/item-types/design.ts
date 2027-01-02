import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildInput } from '../flows/build-input.ts';
import { designOnlyFlow } from '../flows/design-only-flow.ts';

// Triage files a `design` item with the build flow's fields. Only the pools read this type's
// `urgent`, so its flow's input doesn't declare it.
export const design = defineItemType({
  name: 'design',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: designOnlyFlow,
});
