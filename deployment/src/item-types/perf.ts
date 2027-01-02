import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildInput } from '../flows/build-input.ts';
import { buildPerfFlow } from '../flows/build-perf-flow.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const perf = defineItemType({
  name: 'perf',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildPerfFlow,
});
