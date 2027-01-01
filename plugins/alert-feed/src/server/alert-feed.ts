import type { Plugin } from '@boxxy/kit';
import type { Feed, FunctionBody } from '@boxxy/kit/server';
import { alertFeedPlugin } from '../alert-feed-plugin.ts';
import { alertFiring } from '../alert-firing.ts';
import { monthlyReview } from '../monthly-review.ts';
import { createAlertFeed } from './create-alert-feed.ts';
import { createBoxxyItems } from './create-boxxy-items.ts';
import { createGrafanaMonthReader } from './create-grafana-month-reader.ts';
import { createReviewFeed } from './create-review-feed.ts';
import type { AlertFeedConfig } from './types.ts';

// The shape the server takes from a plug-in's server entry.
export interface AlertFeedServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<string, never>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
  readonly feeds: Readonly<Record<string, Feed>>;
}

export function alertFeed(config: AlertFeedConfig): AlertFeedServerPlugin {
  return {
    plugin: alertFeedPlugin,
    hosts: {},
    functions: {},
    feeds: {
      [alertFiring.name]: createAlertFeed(config),
      [monthlyReview.name]: createReviewFeed({
        config,
        grafana: createGrafanaMonthReader(config),
        boxxy: createBoxxyItems(config),
      }),
    },
  };
}
