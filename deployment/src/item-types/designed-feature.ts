import { defineItemType } from '@boxxy/kit';
import { z } from 'zod';
import { buildDesignedFeatureFlow } from '../flows/build-designed-feature-flow.ts';
import { buildInput } from '../flows/build-input.ts';

// Only the pools read this type's `urgent`, so its flow's input doesn't declare it.
export const designedFeature = defineItemType({
  name: 'designed-feature',
  schema: buildInput.extend({ urgent: z.boolean().default(false) }),
  flow: buildDesignedFeatureFlow,
});
