import { createIngest, createMemoryFactLog, noSenderProof } from '@pepys/ingest';
import { checkDeployment, createLogger, toStreamName, toStreamOffset } from '@pepys/kit';
import type { FactEnvelope } from '@pepys/kit';
import { applyFactLog, createTestStore } from '@pepys/testing';
import { systemClock } from '@zgeoff/std';
import type { z } from 'zod';
import { boxxyFamilies } from '../boxxy-families.ts';
import { pepysPlugin } from '../pepys-plugin.ts';
import { boxxyCostQuery } from '../queries/boxxy-cost-query.ts';
import type { costSchema } from '../queries/cost-schema.ts';

export interface IngestStandInOptions {
  // the value of the boxxy path's token variable
  readonly token: string;
}

export interface IngestStandIn extends AsyncDisposable {
  // pepys ingest's receive routes, over a fact log in memory
  readonly handleRequest: (request: Request) => Promise<Response>;

  // every envelope ingest stored on the boxxy streams
  readonly readEnvelopes: () => Promise<readonly FactEnvelope<unknown>[]>;

  // runs the plug-in's consumer over the stored envelopes, then the cost query, as the API answers it
  readonly readCost: (entity: string) => Promise<z.output<typeof costSchema>>;
}

const streams = Object.values(boxxyFamilies).map((family) => toStreamName(family.stream));

// The plug-in in a pepys of its own: ingest's real routes store into a memory fact log, and the
// kit's test store reads that log as the host does, so a query sees only what ingest stored.
export async function createIngestStandIn(options: IngestStandInOptions): Promise<IngestStandIn> {
  const checked = checkDeployment({ name: 'stand-in', plugins: [pepysPlugin] });

  if (!checked.ok) {
    throw new Error(`the plug-in fails the deployment check: ${JSON.stringify(checked.failure)}`);
  }

  const log = createMemoryFactLog({ streams, clock: systemClock });

  const store = await createTestStore({ plugins: [pepysPlugin] });

  // boxxy's source only receives, so ingest never pulls through this fetch.
  const ingest = createIngest({
    deployment: checked.value,
    secrets: { PEPYS_BOXXY_TOKEN: options.token },
    log,
    senderProof: noSenderProof,
    appendRetry: { maxAttempts: 1, retryDelayMs: 0 },
    clock: systemClock,
    fetch: () => Promise.reject(new Error('the ingest stand-in makes no outside call')),
    logger: createLogger({ write: () => null }),
  });

  return {
    handleRequest: ingest.handleRequest,
    readEnvelopes: async () => {
      const envelopes: FactEnvelope<unknown>[] = [];

      for (const stream of streams) {
        const tail = await log.readTail(stream);

        const read = tail.ok ? await log.read(stream, toStreamOffset(0), tail.value) : undefined;

        envelopes.push(...(read?.ok === true ? read.value.map((stored) => stored.fact) : []));
      }

      return envelopes;
    },
    readCost: async (entity) => {
      await applyFactLog(store, log, checked.value);

      return store.query(boxxyCostQuery, { entity });
    },
    [Symbol.asyncDispose]: () => store[Symbol.asyncDispose](),
  };
}
