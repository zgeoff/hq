import { connectGateway } from '@atcx/client/gateway';
import type { Plugin } from '@boxxy/kit';
import { hostReporter } from '@boxxy/kit/server';
import type { FunctionBody, ReporterPort } from '@boxxy/kit/server';
import type { WorkerPort } from '@boxxy/model';
import { atcMessage } from '../atc-message.ts';
import { atcPlugin } from '../atc-plugin.ts';
import { atcSession } from '../atc-session.ts';
import { createAtcSessionHost } from './create-atc-session-host.ts';
import type { AtcSessionConfig } from './create-atc-session-host.ts';
import { writeAtcMessage } from './write-atc-message.ts';

// The server install resolves each secret while it parses its configuration, so the plug-in gets
// the token as a plain value.
export interface AtcConfig extends AtcSessionConfig {
  // the base URL of atc's gateway
  readonly url: string;

  // a bearer token whose atc grant holds the `spawn`, `read`, `kill` and `message` scopes
  readonly token: string;
}

// The shape the server takes from a plug-in's server entry.
export interface AtcServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<typeof atcSession.name, WorkerPort>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
  readonly reporters: Readonly<Record<string, ReporterPort>>;
}

export function atc(config: AtcConfig): AtcServerPlugin {
  const fleet = connectGateway({ url: config.url, token: config.token, fetch: config.fetch });

  return {
    plugin: atcPlugin,
    hosts: { [atcSession.name]: createAtcSessionHost(fleet, config) },
    functions: {},
    reporters: {
      [atcMessage.name]: hostReporter(atcMessage, (delivery, context) =>
        writeAtcMessage(fleet, delivery, context.settings.session),
      ),
    },
  };
}
