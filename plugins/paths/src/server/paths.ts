import type { Plugin } from '@boxxy/kit';
import { hostFunction } from '@boxxy/kit/server';
import type { FunctionBody } from '@boxxy/kit/server';
import { changedPaths } from '../changed-paths.ts';
import { pathsPlugin } from '../paths-plugin.ts';
import { readChangedPaths } from './read-changed-paths.ts';

// The server install resolves each secret while it parses its configuration, so the plug-in gets
// the token as a plain value.
export interface PathsConfig {
  // a token that reads the pull requests and contents of every repo a flow names, and writes nothing
  readonly token: string;

  // the request function the plug-in calls GitHub with, such as the global `fetch`
  readonly fetch: typeof fetch;
}

// The shape the server takes from a plug-in's server entry.
export interface PathsServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<string, never>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
}

export function paths(config: PathsConfig): PathsServerPlugin {
  return {
    plugin: pathsPlugin,
    hosts: {},
    functions: {
      'changed-paths': hostFunction(changedPaths, (input, context) =>
        readChangedPaths(input, {
          token: config.token,
          signal: context.signal,
          fetch: config.fetch,
        }),
      ),
    },
  };
}
