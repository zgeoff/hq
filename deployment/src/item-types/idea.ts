import { defineItemType } from '@boxxy/kit';
import { ideaFlow } from '../flows/idea-flow.ts';
import { ideaInput } from '../flows/idea-input.ts';

export const idea = defineItemType({
  name: 'idea',
  schema: ideaInput,
  flow: ideaFlow,
});
