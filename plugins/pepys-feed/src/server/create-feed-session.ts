import type { Delivered } from '@boxxy/kit/server';
import type { Clock } from '@zgeoff/std';
import { findFailingPayload } from './find-failing-payload.ts';
import { createWorkflowTable } from './workflow-table.ts';
import type { WorkflowFailingPayload } from './workflow-table.ts';

export interface FeedSessionDependencies {
  readonly repos: readonly string[];
  readonly deliver: (payload: unknown) => Promise<Delivered>;
  readonly clock: Clock;
  readonly log: (line: string) => void;

  // The payload of each row that boxxy refused and the feed logged, by row key. The caller keeps it
  // across sessions, so a read that starts again doesn't log a refusal it logged before.
  readonly refusedLogged: Map<string, string>;

  // When it aborts, the session delivers nothing more, even before `close` is called.
  readonly signal: AbortSignal;
}

export interface FeedSession {
  // Applies the messages to the session's copy of the table. After the tail, each row that changed
  // goes to the queue.
  readonly applyMessages: (messages: readonly unknown[]) => void;

  // Marks the tail: queues each failing row, and starts the hourly send.
  readonly reachTail: () => void;

  // Stops the timers, drops the queue, and waits for the delivery in hand.
  readonly close: () => Promise<void>;
}

const retryDelayMs = 60_000;
const hourlyDelayMs = 3_600_000;

// One read of the feed, from the start to the connection's end. It holds the rows, the queue of
// rows to send and their timers, and sends one row at a time. It reads a row's state when its turn
// comes, so a change that arrives during a delivery is never lost, and a row that passes is dropped.
export function createFeedSession(dependencies: FeedSessionDependencies): FeedSession {
  const deliver = dependencies.deliver;
  const clock = dependencies.clock;
  const log = dependencies.log;
  const refusedLogged = dependencies.refusedLogged;
  const table = createWorkflowTable();

  const queue = new Set<string>();
  const cancelTimers = new Set<() => void>();

  const findFailing = (key: string): WorkflowFailingPayload | null =>
    findFailingPayload(table.findRow(key), dependencies.repos);

  let isLive = false;
  let isClosed = false;
  const isOver = (): boolean => isClosed || dependencies.signal.aborted;
  let isSending = false;
  let sending: Promise<void> = Promise.resolve();

  const sendQueued = async (): Promise<void> => {
    for (
      let key = queue.values().next().value;
      key !== undefined;
      key = queue.values().next().value
    ) {
      if (isOver()) {
        break;
      }

      queue.delete(key);

      const payload = findFailing(key);

      if (payload !== null) {
        const answer = await deliver(payload);

        answerDelivery(key, payload, answer);
      }
    }

    isSending = false;
  };

  const enqueue = (key: string): void => {
    queue.add(key);

    if (!isSending && !isOver()) {
      isSending = true;
      sending = sendQueued();
    }
  };

  const enqueueFailing = (): void => {
    for (const key of table.collect()) {
      if (findFailing(key) !== null) {
        enqueue(key);
      }
    }
  };

  const schedule = (fire: () => void, delayMs: number): void => {
    const cancel = clock.schedule(() => {
      cancelTimers.delete(cancel);

      fire();
    }, delayMs);

    cancelTimers.add(cancel);
  };

  const armHourlySend = (): void => {
    schedule(() => {
      enqueueFailing();
      armHourlySend();
    }, hourlyDelayMs);
  };

  const answerDelivery = (
    key: string,
    payload: WorkflowFailingPayload,
    answer: Delivered,
  ): void => {
    const subject = `${payload.repository} ${payload.workflowPath}, run ${payload.runID}`;

    if (answer.kind === 'retry' && !isOver()) {
      log(`pepys feed: boxxy asked for ${subject} again in a minute: ${answer.reason}`);

      schedule(() => {
        enqueue(key);
      }, retryDelayMs);
    }

    if (answer.kind === 'refused') {
      const state = JSON.stringify(payload);

      if (refusedLogged.get(key) !== state) {
        refusedLogged.set(key, state);

        log(`pepys feed: boxxy refused ${subject}: ${answer.reason}`);
      }
    }
  };

  return {
    applyMessages: (messages) => {
      for (const message of messages) {
        const applied = table.apply(message);

        if (applied.kind === 'rejected') {
          log(`pepys feed: skipped a row that did not parse, key ${applied.key ?? 'unknown'}`);
        }

        if (applied.kind === 'changed' && isLive && findFailing(applied.key) !== null) {
          enqueue(applied.key);
        }
      }
    },
    reachTail: () => {
      isLive = true;

      enqueueFailing();
      armHourlySend();
    },
    close: async () => {
      isClosed = true;

      for (const cancel of cancelTimers) {
        cancel();
      }

      cancelTimers.clear();
      queue.clear();

      await sending;
    },
  };
}
