import { contract } from '@boxxy/contract';
import { ORPCError, implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { HttpResponse, http } from 'msw';

export const boxxyURL = 'https://boxxy.example.test';

interface FakeEntry {
  readonly kind: 'attempt' | 'message' | 'close';
  readonly sequence: number;
  readonly [field: string]: unknown;
}

interface FakeItem {
  readonly key: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly fields: Readonly<Record<string, unknown>>;
  live: boolean;
  readonly entries: FakeEntry[];

  // each run the flow wants, by key, with whether an attempt of it is going
  readonly wanted: Map<string, 'wanted' | 'going'>;
}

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
const items = new Map<string, FakeItem>();

let sequence = 0;
const boxxy = implement(contract).$context<RequestContext>();

const list = boxxy.item.list.handler((call) => ({
  items: [...items.values()]
    .filter((item) => call.input.type === undefined || item.type === call.input.type)
    .filter((item) => call.input.live === undefined || item.live === call.input.live)
    .map((item) => ({ item: item.key, type: item.type, title: item.title, live: item.live })),
}));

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
    wanted: [...item.wanted].map(([key, state]) => ({
      key,
      state,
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
    entries: item.entries,
  };
});

const close = boxxy.item.close.handler((call) => {
  const input = call.input;
  const item = readLiveItem(input.item);

  item.live = false;

  item.wanted.clear();
  item.entries.push({ kind: 'close', sequence: takeSequence(), reason: input.reason });

  return { item: item.key };
});

const send = boxxy.item.send.handler((call) => {
  const input = call.input;
  const item = readLiveItem(input.item);
  const taken = takeSequence();

  item.entries.push({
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

function readAnyItem(key: string): FakeItem {
  const item = items.get(key);

  if (item === undefined) {
    throw new ORPCError('item_not_found', { message: 'No item has that key.' });
  }

  return item;
}

function readLiveItem(key: string): FakeItem {
  const item = items.get(key);

  if (item === undefined) {
    throw new ORPCError('item_not_found', { message: 'No item has that key.' });
  }

  if (!item.live) {
    throw new ORPCError('item_ended', { message: 'The item has ended.' });
  }

  return item;
}

function takeSequence(): number {
  sequence += 1;

  return sequence;
}

// Clears what the tests seeded, after each test.
export function resetBoxxyServer(): void {
  callers.clear();
  items.clear();

  sequence = 0;
}

// Seeds a token, and the caller that the server install's middleware names for it.
export function seedBoxxyToken(token: string, caller: string): void {
  callers.set(token, caller);
}

// Files a live item under its key, as boxxy's dispatch does, and returns the keys it filed: none
// when the store already holds the key, open or ended. The item's flow wants its first run,
// `build/1`.
export function fileBoxxyItem(filing: FakeFiling): readonly string[] {
  if (items.has(filing.key)) {
    return [];
  }

  items.set(filing.key, {
    ...filing,
    live: true,
    entries: [],
    wanted: new Map([['build/1', 'wanted']]),
  });

  return [filing.key];
}

// Starts an attempt of a run the item wants.
export function startBoxxyRun(key: string, run: string): void {
  readLiveItem(key).wanted.set(run, 'going');
}

// Settles the run's attempt, which then shows in the item's history.
export function settleBoxxyRun(key: string, run: string): void {
  const item = readLiveItem(key);

  item.wanted.delete(run);
  item.entries.push({ kind: 'attempt', sequence: takeSequence(), key: run });
}

// Ends an item as its flow would, such as once a merge lands.
export function endBoxxyItem(key: string): void {
  const item = readLiveItem(key);

  item.live = false;

  item.wanted.clear();
}

// The keys of the items the stand-in holds open.
export function listLiveBoxxyItems(): string[] {
  return [...items.values()].filter((item) => item.live).map((item) => item.key);
}

// What became of an item: whether it is live, why it was closed, and each message it took.
export function readBoxxyItem(key: string) {
  const item = readAnyItem(key);
  const closed = item.entries.find((entry) => entry.kind === 'close');

  return {
    live: item.live,
    closeReason: closed === undefined ? null : closed['reason'],
    messages: item.entries
      .filter((entry) => entry.kind === 'message')
      .map((entry): TakenMessage => ({
        name: String(entry['name']),
        value: entry['value'],
        by: String(entry['by']),
      })),
  };
}
