import type { Plugin } from '@boxxy/kit';
import type { Feed, FunctionBody } from '@boxxy/kit/server';
import { pepysFeedPlugin } from '../pepys-feed-plugin.ts';
import { workflowFailing } from '../workflow-failing.ts';
import { createWorkflowFeed } from './create-workflow-feed.ts';
import type { PepysFeedConfig } from './types.ts';

// The shape the server takes from a plug-in's server entry.
export interface PepysFeedServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<string, never>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
  readonly feeds: Readonly<Record<string, Feed>>;
}

export function pepysFeed(config: PepysFeedConfig): PepysFeedServerPlugin {
  return {
    plugin: pepysFeedPlugin,
    hosts: {},
    functions: {},
    feeds: { [workflowFailing.name]: createWorkflowFeed(config) },
  };
}
