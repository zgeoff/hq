import { definePlugin } from '@boxxy/kit';
import { alertFiring } from './alert-firing.ts';

export const alertFeedPlugin = definePlugin({
  name: 'boxxy-alert-feed',
  events: [alertFiring],
});
