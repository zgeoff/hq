import { definePlugin } from '@boxxy/kit';
import { workflowFailing } from './workflow-failing.ts';

export const pepysFeedPlugin = definePlugin({
  name: 'boxxy-pepys-feed',
  events: [workflowFailing],
});
