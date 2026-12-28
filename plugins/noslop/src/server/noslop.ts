import type { Plugin } from '@boxxy/kit';
import type { FunctionBody } from '@boxxy/kit/server';
import type { WorkerPort } from '@boxxy/model';
import { noslopImp } from '../noslop-imp.ts';
import { noslopPlugin } from '../noslop-plugin.ts';
import { createImpzImpHost } from './create-impz-imp-host.ts';
import type { ImpzImpHostConfig, ImpzImpHostDependencies } from './create-impz-imp-host.ts';
import { createNoslopImpHost } from './create-noslop-imp-host.ts';
import type { NoslopImpHostConfig, NoslopImpHostDependencies } from './create-noslop-imp-host.ts';

// The server install resolves each secret while it parses its configuration, so the plug-in gets
// the token and the App's keys as plain values.
export interface NoslopImpConfig extends NoslopImpHostConfig {
  // impd's API, with a token that manages the `reviews` project only
  readonly impd: ImpzImpHostConfig;
}

export type NoslopImpDependencies = ImpzImpHostDependencies & NoslopImpHostDependencies;

// The shape the server takes from a plug-in's server entry.
export interface NoslopServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<typeof noslopImp.name, WorkerPort>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
}

export function noslop(
  config: NoslopImpConfig,
  dependencies: NoslopImpDependencies,
): NoslopServerPlugin {
  const impHost = createImpzImpHost(config.impd, dependencies);

  return {
    plugin: noslopPlugin,
    hosts: { [noslopImp.name]: createNoslopImpHost(impHost, config, dependencies) },
    functions: {},
  };
}
