import type { contract } from '@boxxy/contract';
import { ORPCError, createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { toSettledResult } from '@zgeoff/std';
import type { z } from 'zod';
import type { alertCleared } from '../alert-cleared.ts';
import { alertClearedMessage, alertItemType } from '../constants.ts';
import type { ItemProgress } from './pick-clear-action.ts';
import type { AlertFeedConfig } from './types.ts';

type BoxxyClient = ContractRouterClient<typeof contract>;

// `ended`: the item ended or went away before the call, so there is nothing left to do.
export type ItemCall<Value> =
  | { readonly kind: 'done'; readonly value: Value }
  | { readonly kind: 'ended' }
  | { readonly kind: 'failed'; readonly reason: string };

// The calls the feed makes on boxxy's own items, through boxxy's RPC with the feed's token.
export interface BoxxyItems {
  // the keys of every live item
  readonly listLive: () => Promise<ItemCall<readonly string[]>>;
  readonly readProgress: (item: string) => Promise<ItemCall<ItemProgress>>;
  readonly close: (item: string, reason: string) => Promise<ItemCall<null>>;
  readonly tellCleared: (
    item: string,
    value: z.input<typeof alertCleared>,
  ) => Promise<ItemCall<null>>;
}

// how long one call to boxxy may take before the feed gives up on it until the next read
const boxxyTimeoutMs = 30_000;

// the path boxxy's server serves its RPC handler under
const rpcPath = '/rpc';

export function createBoxxyItems(config: AlertFeedConfig): BoxxyItems {
  const link = new RPCLink({
    url: rpcPath,
    origin: config.boxxy.url,
    headers: { authorization: `Bearer ${config.boxxy.token}` },
    fetch: (request, init) =>
      config.fetch(request, {
        ...init,
        signal: AbortSignal.any([
          ...(init.signal ? [init.signal] : []),
          AbortSignal.timeout(boxxyTimeoutMs),
        ]),
      }),
  });

  const client: BoxxyClient = createORPCClient(link);

  return {
    listLive: () =>
      callBoxxy(async () => {
        const listed = await client.item.list({ type: alertItemType, live: true });

        return listed.items.map((summary) => summary.item);
      }),
    readProgress: (item) =>
      callBoxxy(async () => {
        // why before history: a run that settles between the two reads is going in the first, or
        // settled in the second, so a started run never reads as unstarted
        const why = await client.item.why({ item });
        const history = await client.history.pull({ item });

        return { entries: history.entries, wanted: why.wanted };
      }),
    close: (item, reason) =>
      callBoxxy(async () => {
        await client.item.close({ item, reason });

        return null;
      }),
    tellCleared: (item, value) =>
      callBoxxy(async () => {
        await client.item.send({ item, message: alertClearedMessage, value });

        return null;
      }),
  };
}

async function callBoxxy<Value>(call: () => Promise<Value>): Promise<ItemCall<Value>> {
  const settled = await toSettledResult(call());

  if (settled.status === 'fulfilled') {
    return { kind: 'done', value: settled.value };
  }

  const error = settled.reason;

  if (error instanceof ORPCError && isEndedCode(error.code)) {
    return { kind: 'ended' };
  }

  return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
}

// codes boxxy answers for an item that ended, or that its store doesn't hold
const endedCodes: ReadonlySet<string> = new Set(['item_ended', 'item_not_found']);

function isEndedCode(code: unknown): boolean {
  return typeof code === 'string' && endedCodes.has(code);
}
