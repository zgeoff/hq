import type { Clock } from '@zgeoff/std';
import { createEventParser } from './create-event-parser.ts';
import type { FeedSession } from './create-feed-session.ts';
import { parseFeedEvent } from './parse-feed-event.ts';
import { parseMessageList } from './parse-message-list.ts';
import { workflowStatusTable } from './workflow-table.ts';

export interface PepysReaderDependencies {
  readonly url: string;
  readonly fetch: typeof fetch;
  readonly clock: Clock;
}

// `unreachable`: pepys didn't answer as the feed's protocol says, or the connection broke or went
// quiet. `ended`: the stream closed, or the read was stopped.
export type ReadOutcome =
  | { readonly kind: 'unreachable'; readonly reason: string }
  | { readonly kind: 'ended' };

interface ReadSession extends Pick<FeedSession, 'applyMessages' | 'reachTail'> {
  // says that pepys answered a live read
  readonly openLive: () => void;
}

// pepys sends a keep-alive at least once a minute.
const quietLimitMs = 120_000;

// Reads the feed once from its start: through the consumer's redirect, page by page to the tail,
// then live until the stream closes or the connection breaks. It does the network reads and leaves
// each decision to the session.
export async function readPepysFeed(
  dependencies: PepysReaderDependencies,
  session: ReadSession,
  stopSignal: AbortSignal,
): Promise<ReadOutcome> {
  const connection = new AbortController();

  let isQuiet = false;
  const quietTimer: { cancel: (() => void) | undefined } = { cancel: undefined };

  const touch = (): void => {
    quietTimer.cancel?.();

    quietTimer.cancel = dependencies.clock.schedule(() => {
      isQuiet = true;

      connection.abort();
    }, quietLimitMs);
  };

  try {
    touch();

    return await followFeed(dependencies, session, {
      signal: AbortSignal.any([stopSignal, connection.signal]),
      touch,
    });
  } catch (error) {
    if (stopSignal.aborted) {
      return { kind: 'ended' };
    }

    return {
      kind: 'unreachable',
      reason: isQuiet ? 'no bytes for 2 minutes' : describeFailure(error),
    };
  } finally {
    quietTimer.cancel?.();
  }
}

interface Connection {
  readonly signal: AbortSignal;

  // says the connection just sent bytes
  readonly touch: () => void;
}

async function followFeed(
  dependencies: PepysReaderDependencies,
  session: ReadSession,
  connection: Connection,
): Promise<ReadOutcome> {
  const consumerURL = `${dependencies.url.replace(/\/+$/u, '')}/rpc/feeds/${workflowStatusTable}`;

  const redirect = await dependencies.fetch(consumerURL, {
    redirect: 'manual',
    signal: connection.signal,
  });

  await redirect.body?.cancel();

  const location = redirect.headers.get('location');

  if (redirect.status !== 307 || location === null) {
    return { kind: 'unreachable', reason: `pepys answered ${redirect.status} for the feed` };
  }

  connection.touch();

  const streamURL = new URL(location, consumerURL);

  let offset = '-1';

  for (;;) {
    const page = await dependencies.fetch(withQuery(streamURL, { offset }), {
      signal: connection.signal,
    });

    if (page.status === 410) {
      await page.body?.cancel();

      return { kind: 'ended' };
    }

    if (page.status !== 200) {
      await page.body?.cancel();

      return { kind: 'unreachable', reason: `pepys answered ${page.status} for a page` };
    }

    const text = await page.text();

    connection.touch();

    if (page.headers.get('stream-closed') === 'true') {
      return { kind: 'ended' };
    }

    const messages = parseMessageList(text);
    const nextOffset = page.headers.get('stream-next-offset');

    if (messages === null || nextOffset === null) {
      return { kind: 'unreachable', reason: 'a page was not a list of messages with an offset' };
    }

    session.applyMessages(messages);

    offset = nextOffset;

    if (page.headers.get('stream-up-to-date') === 'true') {
      break;
    }
  }

  session.reachTail();

  return followLive(dependencies, session, connection, { streamURL, offset });
}

function withQuery(url: URL, query: Readonly<Record<string, string>>): string {
  const next = new URL(url);

  for (const [name, value] of Object.entries(query)) {
    next.searchParams.set(name, value);
  }

  return next.href;
}

interface StreamPosition {
  readonly streamURL: URL;
  readonly offset: string;
}

const reconnectDelayMs = 1000;

// pepys ends each live connection after a few minutes, and the session goes on from the offset it
// reached. The log only grows, so a read from the start each time would cost more and more.
async function followLive(
  dependencies: PepysReaderDependencies,
  session: ReadSession,
  connection: Connection,
  start: StreamPosition,
): Promise<ReadOutcome> {
  let offset = start.offset;

  for (;;) {
    const read = await readLive(dependencies, session, connection, { ...start, offset });

    if (read.kind !== 'paused') {
      return read;
    }

    offset = read.offset;

    await dependencies.clock.sleep(reconnectDelayMs, connection.signal);
  }
}

async function readLive(
  dependencies: PepysReaderDependencies,
  session: ReadSession,
  connection: Connection,
  position: StreamPosition,
): Promise<ReadOutcome | { readonly kind: 'paused'; readonly offset: string }> {
  let offset = position.offset;

  const response = await dependencies.fetch(
    withQuery(position.streamURL, { offset, live: 'sse' }),
    { headers: { accept: 'text/event-stream' }, signal: connection.signal },
  );

  if (response.status === 410) {
    await response.body?.cancel();

    return { kind: 'ended' };
  }

  if (response.status !== 200 || response.body === null) {
    await response.body?.cancel();

    return { kind: 'unreachable', reason: `pepys answered ${response.status} for the live read` };
  }

  session.openLive();

  const parser = createEventParser();

  const decoder = new TextDecoder();

  const chunks: AsyncIterable<Uint8Array> = response.body;

  for await (const chunk of chunks) {
    connection.touch();

    for (const event of parser.push(decoder.decode(chunk, { stream: true }))) {
      const read = parseFeedEvent(event);

      if (read.kind === 'closed') {
        return { kind: 'ended' };
      }

      if (read.kind === 'messages') {
        session.applyMessages(read.messages);
      }

      if (read.kind === 'offset') {
        offset = read.offset;
      }
    }
  }

  return { kind: 'paused', offset };
}

function describeFailure(error: unknown): string {
  return Error.isError(error) ? error.message : String(error);
}
