import { definePlugin } from '@boxxy/kit';
import type { Plugin } from '@boxxy/kit';
import type { FunctionBody } from '@boxxy/kit/server';
import type { Fact, FactSink, SinkAnswer, WorkerPort } from '@boxxy/model';
import { boxxyRoute, boxxyTokenHeader } from '../constants.ts';
import { pickSinkAnswer } from './pick-sink-answer.ts';

// The server install resolves each secret while it parses its configuration, so the plug-in gets
// the token as a plain value.
export interface PepysSinkConfig {
  // the base URL of pepys ingest, such as `http://ingest.example.test:8080`
  readonly url: string;

  // the server's service token, which the boxxy path of ingest checks
  readonly token: string;

  // the request function the sink posts with, such as the global `fetch`
  readonly fetch: typeof fetch;
}

// The shape the server takes from a plug-in's server entry.
export interface PepysServerPlugin {
  readonly plugin: Plugin;
  readonly hosts: Readonly<Record<string, WorkerPort>>;
  readonly functions: Readonly<Record<string, FunctionBody>>;
  readonly sinks: readonly FactSink[];
}

const boxxyPepysPlugin = definePlugin({ name: 'boxxy-pepys' });

export function pepysSink(config: PepysSinkConfig): PepysServerPlugin {
  return {
    plugin: boxxyPepysPlugin,
    hosts: {},
    functions: {},
    sinks: [{ name: 'pepys', send: (facts) => writeFactBatch(config, facts) }],
  };
}

// A request with no answer in this time may still be stored, so it waits for a resend.
const requestTimeoutMs = 3000;

async function writeFactBatch(
  config: PepysSinkConfig,
  facts: readonly Fact[],
): Promise<SinkAnswer> {
  try {
    const signal = AbortSignal.timeout(requestTimeoutMs);

    const response = await config.fetch(new URL(boxxyRoute, config.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', [boxxyTokenHeader]: `Bearer ${config.token}` },
      body: JSON.stringify(facts),
      signal,
    });

    if (response.status === 413 && facts.length > 1) {
      await response.body?.cancel();

      const middle = Math.floor(facts.length / 2);

      const first = await writeFactBatch(config, facts.slice(0, middle));

      return first.kind === 'stored' ? await writeFactBatch(config, facts.slice(middle)) : first;
    }

    const body: unknown = await response.json().catch(() => null);

    signal.throwIfAborted();

    return pickSinkAnswer(response.status, body);
  } catch (error) {
    return { kind: 'retry', reason: error instanceof Error ? error.message : String(error) };
  }
}
