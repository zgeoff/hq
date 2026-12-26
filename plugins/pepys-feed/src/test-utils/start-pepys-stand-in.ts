interface ChangeEntry {
  readonly batch: number;
  readonly messages: readonly unknown[];
}

export interface StandInOptions {
  // the messages of each change log entry of the first version, from batch 1
  readonly entries?: readonly (readonly unknown[])[];

  // the most entries one page holds
  readonly pageSize?: number;
}

export interface PepysStandIn {
  // the base URL, which serves `/rpc/feeds/`
  readonly url: string;

  // each request the stand-in has answered, as `path?query`
  readonly requests: readonly string[];

  // adds one entry to the current version, and sends it to each live read
  readonly appendEntry: (messages: readonly unknown[]) => void;

  // makes a new version current, and ends each live read of the old one as a closed stream
  readonly swapVersion: (entries: readonly (readonly unknown[])[]) => void;

  // answers the consumer's path with this status in place of the redirect; null restores it
  readonly answerConsumerWith: (status: number | null) => void;

  // answers each request of a stream with this status; null restores the stream
  readonly answerStreamWith: (status: number | null) => void;

  // answers each live read with this status; null restores it
  readonly answerLiveWith: (status: number | null) => void;

  // sends a control event to each live read
  readonly sendKeepAlive: () => void;

  // cuts each connection off, as a network failure does, and serves again on the same port
  readonly dropConnections: () => Promise<void>;

  // ends each live read as pepys does at its time limit
  readonly endConnections: () => void;

  // the live reads that are open now
  readonly countLive: () => number;

  // the bytes sent on every live read since the start
  readonly countLiveBytes: () => number;

  readonly stop: () => Promise<void>;
}

interface LiveRead {
  readonly version: string;
  readonly controller: ReadableStreamDefaultController<Uint8Array>;
}

const consumerPath = '/rpc/feeds/github_workflow_status';

const textEncoder = new TextEncoder();

// A local server that speaks pepys's change feed as the docs describe it: the consumer's path
// redirects to the current version's stream, a stream answers pages of messages with offsets, a live
// read sends data and control events, and a version that isn't current is closed.
export function startPepysStandIn(options: StandInOptions = {}): PepysStandIn {
  const pageSize = options.pageSize ?? 100;

  const versions = new Map<string, ChangeEntry[]>();
  const liveReads = new Set<LiveRead>();

  const requests: string[] = [];
  let versionNumber = 1;
  let consumerStatus: number | null = null;
  let streamStatus: number | null = null;
  let liveStatus: number | null = null;
  let liveBytes = 0;

  versions.set('v1', toEntries(options.entries ?? []));

  const currentVersion = (): string => `v${versionNumber}`;
  const entriesOf = (version: string): ChangeEntry[] => versions.get(version) ?? [];
  const tailOf = (version: string): number => entriesOf(version).at(-1)?.batch ?? 0;

  const sendTo = (read: LiveRead, event: string): void => {
    const bytes = textEncoder.encode(event);

    liveBytes += bytes.length;

    read.controller.enqueue(bytes);
  };

  const answerStream = (url: URL, version: string): Response => {
    const offset = url.searchParams.get('offset') ?? '-1';
    const after = readAfter(offset, tailOf(version));
    const isClosed = version !== currentVersion();

    if (after > tailOf(version)) {
      return new Response('past the tail', { status: 410 });
    }

    if (url.searchParams.get('live') === 'sse') {
      if (liveStatus !== null) {
        return new Response('no', { status: liveStatus });
      }

      return buildLiveAnswer(version, after, isClosed);
    }

    if (isClosed) {
      return new Response('[]', {
        headers: {
          'stream-next-offset': formatOffset(after),
          'stream-up-to-date': 'true',
          'stream-closed': 'true',
        },
      });
    }

    const page = entriesOf(version)
      .filter((entry) => entry.batch > after)
      .slice(0, pageSize);

    const end = page.at(-1)?.batch ?? after;

    return Response.json(
      page.flatMap((entry) => entry.messages),
      {
        headers: {
          'content-type': 'application/json',
          'stream-next-offset': formatOffset(end),
          ...(end >= tailOf(version) ? { 'stream-up-to-date': 'true' } : {}),
        },
      },
    );
  };

  const buildLiveAnswer = (version: string, after: number, isClosed: boolean): Response => {
    let ownRead: LiveRead | undefined;

    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const read: LiveRead = { version, controller };

        ownRead = read;

        if (isClosed) {
          sendTo(read, formatControl(after, { streamClosed: true }));

          controller.close();

          return;
        }

        const pending = entriesOf(version).filter((entry) => entry.batch > after);

        if (pending.length > 0) {
          sendTo(read, formatData(pending.flatMap((entry) => entry.messages)));
        }

        sendTo(read, formatControl(tailOf(version), { upToDate: true }));

        liveReads.add(read);
      },
      cancel: () => {
        if (ownRead !== undefined) {
          liveReads.delete(ownRead);
        }
      },
    });

    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  };

  const handleRequest = (request: Request): Response => {
    const url = new URL(request.url);

    requests.push(`${url.pathname}${url.search}`);

    if (url.pathname === consumerPath) {
      return consumerStatus === null
        ? new Response(null, {
            status: 307,
            headers: { location: `${consumerPath}/${currentVersion()}${url.search}` },
          })
        : new Response('no', { status: consumerStatus });
    }

    if (url.pathname.startsWith(`${consumerPath}/`)) {
      if (streamStatus !== null) {
        return new Response('no', { status: streamStatus });
      }

      return answerStream(url, url.pathname.slice(consumerPath.length + 1));
    }

    return new Response('not found', { status: 404 });
  };

  const serve = (port: number) =>
    Bun.serve({ hostname: '127.0.0.1', port, idleTimeout: 0, fetch: handleRequest });

  let server = serve(0);
  const port = Number(new URL(server.url).port);

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    appendEntry: (messages) => {
      const entries = entriesOf(currentVersion());
      const entry = { batch: tailOf(currentVersion()) + 1, messages };

      entries.push(entry);

      for (const read of liveReads) {
        if (read.version === currentVersion()) {
          sendTo(read, formatData(messages));
          sendTo(read, formatControl(entry.batch, { upToDate: true }));
        }
      }
    },
    swapVersion: (entries) => {
      const previous = currentVersion();

      versionNumber += 1;

      versions.set(currentVersion(), toEntries(entries));

      for (const read of liveReads) {
        if (read.version === previous) {
          sendTo(read, formatControl(tailOf(previous), { streamClosed: true }));

          read.controller.close();
          liveReads.delete(read);
        }
      }
    },
    answerConsumerWith: (status) => {
      consumerStatus = status;
    },
    answerStreamWith: (status) => {
      streamStatus = status;
    },
    answerLiveWith: (status) => {
      liveStatus = status;
    },
    sendKeepAlive: () => {
      for (const read of liveReads) {
        sendTo(read, formatControl(tailOf(read.version), { upToDate: true }));
      }
    },
    dropConnections: async () => {
      liveReads.clear();

      // the new server takes the port before the wait, so a client that reads again finds it
      const stopped = server.stop(true);

      server = serve(port);

      await stopped;
    },
    endConnections: () => {
      for (const read of liveReads) {
        read.controller.close();
      }

      liveReads.clear();
    },
    countLive: () => liveReads.size,
    countLiveBytes: () => liveBytes,
    stop: () => server.stop(true),
  };
}

function toEntries(entries: readonly (readonly unknown[])[]): ChangeEntry[] {
  return entries.map((messages, index) => ({ batch: index + 1, messages }));
}

function readAfter(offset: string, tail: number): number {
  if (offset === '-1') {
    return 0;
  }

  return offset === 'now' ? tail : Number(offset);
}

function formatOffset(batch: number): string {
  return String(batch).padStart(16, '0');
}

function formatControl(batch: number, flags: Readonly<Record<string, boolean>>): string {
  return `event: control\ndata:${JSON.stringify({ streamNextOffset: formatOffset(batch), ...flags })}\n\n`;
}

function formatData(messages: readonly unknown[]): string {
  return `event: data\ndata:${JSON.stringify(messages)}\n\n`;
}
