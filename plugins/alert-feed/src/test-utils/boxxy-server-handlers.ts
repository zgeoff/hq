import { contract } from '@boxxy/contract';
import { Collection } from '@msw/data';
import { ORPCError, implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { toExactOptional } from '@zgeoff/std';
import { HttpResponse, http } from 'msw';
import { z } from 'zod';

export const boxxyURL = 'https://boxxy.example.test';

// an item the stand-in holds
const fakeItem = z.object({
  key: z.string().min(1),
  type: z.string().min(1),
  title: z.string().default(''),
  body: z.string().default(''),
  fields: z.record(z.string(), z.unknown()).default({}),
  live: z.boolean().default(true),
});

// an entry of an item's history, as boxxy's history.pull returns it
const fakeEntry = z.object({
  item: z.string().min(1),
  kind: z.enum(['attempt', 'message', 'close']),
  sequence: z.number().int().positive(),

  // the attempt's run
  key: z.string().optional(),

  // the message's name, value and sender
  name: z.string().optional(),
  value: z.unknown().optional(),
  by: z.string().optional(),

  // why the item was closed
  reason: z.string().optional(),
});

// a run an item's flow wants, with whether an attempt of it is going
const fakeWantedRun = z.object({
  item: z.string().min(1),
  run: z.string().min(1),
  state: z.enum(['wanted', 'going']).default('wanted'),
});

const items = new Collection({ schema: fakeItem });
const entries = new Collection({ schema: fakeEntry });
const wantedRuns = new Collection({ schema: fakeWantedRun });

// An item as a test files it.
export interface FakeFiling {
  readonly key: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

// A message the stand-in took, as a test reads it back.
interface TakenMessage {
  readonly name: string;
  readonly value: unknown;
  readonly by: string;
}

interface RequestContext {
  // the caller the token names
  readonly caller: string;
}

const callers = new Map<string, string>();

let sequence = 0;

// how many item.list calls the stand-in fails before it answers
let listFailures = 0;
const boxxy = implement(contract).$context<RequestContext>();

const list = boxxy.item.list.handler((call) => {
  if (listFailures > 0) {
    listFailures -= 1;
    throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'the store is down' });
  }

  return {
    items: items
      .all()
      .filter((item) => call.input.type === undefined || item.type === call.input.type)
      .filter((item) => call.input.live === undefined || item.live === call.input.live)
      .map((item) => ({ item: item.key, type: item.type, title: item.title, live: item.live })),
  };
});

const why = boxxy.item.why.handler((call) => {
  const input = call.input;
  const item = readAnyItem(input.item);

  return {
    version: 'version-1',
    flow: `build-${item.type}`,
    trigger: sequence,
    reads: [],
    verdict: { kind: item.live ? 'waiting' : 'end' },
    awaits: [],
    wanted: wantedRuns
      .findMany((query) => query.where({ item: item.key }))
      .map((wanted) => ({
        key: wanted.run,
        state: wanted.state,
        pool: null,
        ahead: null,
        limits: [],
        returned: null,
        returnedDetail: null,
        pausedUntil: null,
      })),
    faults: [],
  };
});

const pull = boxxy.history.pull.handler((call) => {
  const input = call.input;
  const item = readAnyItem(input.item);

  return {
    item: {
      key: item.key,
      type: item.type,
      title: item.title,
      body: item.body,
      fields: item.fields,
    },
    entries: entries
      .findMany((query) => query.where({ item: item.key }))
      .map((entry) => toExactOptional({ ...entry, item: undefined })),
  };
});

const close = boxxy.item.close.handler(async (call) => {
  const input = call.input;
  const item = readLiveItem(input.item);

  await endItem(item.key);

  await entries.create({
    item: item.key,
    kind: 'close',
    sequence: takeSequence(),
    reason: input.reason,
  });

  return { item: item.key };
});

const send = boxxy.item.send.handler(async (call) => {
  const input = call.input;
  const item = readLiveItem(input.item);
  const taken = takeSequence();

  await entries.create({
    item: item.key,
    kind: 'message',
    sequence: taken,
    name: input.message,
    value: input.value,
    by: call.context.caller,
  });

  return { item: item.key, message: input.message, sequence: taken };
});

const rpc = new RPCHandler({
  item: { list, why, close, send },
  history: { pull },
});

// A small boxxy server that serves the item calls the alert feed makes through boxxy's own
// contract, over items the test files. It answers 401 to a token no test seeded.
export const boxxyServerHandlers = [
  http.post(`${boxxyURL}/rpc/*`, async (info) => {
    const request = info.request;
    const token = request.headers.get('authorization')?.replace(/^Bearer /u, '');
    const caller = token === undefined ? undefined : callers.get(token);

    if (caller === undefined) {
      return new HttpResponse(null, { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    }

    const handled = await rpc.handle(request, { prefix: '/rpc', context: { caller } });

    return handled.matched ? handled.response : HttpResponse.json(null, { status: 404 });
  }),
];

type FakeItem = z.output<typeof fakeItem>;

function readAnyItem(key: string): FakeItem {
  const item = items.findFirst((query) => query.where({ key }));

  if (item === undefined) {
    throw new ORPCError('item_not_found', { message: 'No item has that key.' });
  }

  return item;
}

function readLiveItem(key: string): FakeItem {
  const item = items.findFirst((query) => query.where({ key }));

  if (item === undefined) {
    throw new ORPCError('item_not_found', { message: 'No item has that key.' });
  }

  if (!item.live) {
    throw new ORPCError('item_ended', { message: 'The item has ended.' });
  }

  return item;
}

async function endItem(key: string): Promise<void> {
  await items.update((query) => query.where({ key }), {
    data: (item) => {
      item.live = false;
    },
  });

  wantedRuns.deleteMany((query) => query.where({ item: key }));
}

function takeSequence(): number {
  sequence += 1;

  return sequence;
}

// Clears what the tests seeded, after each test.
export function resetBoxxyServer(): void {
  callers.clear();

  // an entry and a wanted run name their item, so they go before the items
  entries.clear();
  wantedRuns.clear();
  items.clear();

  sequence = 0;
  listFailures = 0;
}

// Fails the next `count` item.list calls with a server error, as a store that is down would.
export function failBoxxyList(count: number): void {
  listFailures = count;
}

// Seeds a token, and the caller that the server install's middleware names for it.
export function seedBoxxyToken(token: string, caller: string): void {
  callers.set(token, caller);
}

// Files a live item under its key, as boxxy's dispatch does, and returns the keys it filed: none
// when the store already holds the key, open or ended. The item's flow wants its first run,
// `build/1`.
export async function fileBoxxyItem(filing: FakeFiling): Promise<readonly string[]> {
  if (items.findFirst((query) => query.where({ key: filing.key })) !== undefined) {
    return [];
  }

  await items.create(filing);
  await wantedRuns.create({ item: filing.key, run: 'build/1' });

  return [filing.key];
}

// Starts an attempt of a run, which the item then wants as going.
export async function startBoxxyRun(key: string, run: string): Promise<void> {
  readLiveItem(key);

  wantedRuns.delete((query) => query.where({ item: key, run }));

  await wantedRuns.create({ item: key, run, state: 'going' });
}

// Settles the run's attempt, which then shows in the item's history.
export async function settleBoxxyRun(key: string, run: string): Promise<void> {
  readLiveItem(key);

  wantedRuns.delete((query) => query.where({ item: key, run }));

  await entries.create({ item: key, kind: 'attempt', sequence: takeSequence(), key: run });
}

// Ends an item as its flow would, such as once a merge lands.
export async function endBoxxyItem(key: string): Promise<void> {
  readLiveItem(key);

  await endItem(key);
}

// The keys of the items the stand-in holds open.
export function listLiveBoxxyItems(): string[] {
  return items.findMany((query) => query.where({ live: true })).map((item) => item.key);
}

// What became of an item: whether it is live, why it was closed, and each message it took.
export function readBoxxyItem(key: string) {
  const item = readAnyItem(key);
  const closed = entries.findFirst((query) => query.where({ item: key, kind: 'close' }));

  return {
    live: item.live,
    closeReason: closed?.reason ?? null,
    messages: entries
      .findMany((query) => query.where({ item: key, kind: 'message' }))
      .map((entry): TakenMessage => ({
        name: entry.name ?? '',
        value: entry.value,
        by: entry.by ?? '',
      })),
  };
}
