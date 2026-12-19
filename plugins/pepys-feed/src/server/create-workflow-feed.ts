import type { Delivered, Feed } from '@boxxy/kit/server';
import { createFeedSession } from './create-feed-session.ts';
import { pickRestartDelayMs } from './pick-restart-delay-ms.ts';
import { readPepysFeed } from './read-pepys-feed.ts';
import type { ReadOutcome } from './read-pepys-feed.ts';
import type { PepysFeedConfig } from './types.ts';

// The feed of `workflow-failing`. `start` returns at once, and the feed reads pepys until `stop`.
export function createWorkflowFeed(config: PepysFeedConfig): Feed {
  return {
    start: (deliver) => {
      const stopped = new AbortController();

      const running = runFeedLoop(config, {
        deliver,
        signal: stopped.signal,
        refusedLogged: new Map(),
      });

      return {
        stop: async () => {
          stopped.abort();

          await running;
        },
      };
    },
  };
}

interface FeedRun {
  readonly deliver: (payload: unknown) => Promise<Delivered>;
  readonly signal: AbortSignal;

  // kept across reads, so a read that starts again doesn't log a refusal it logged before
  readonly refusedLogged: Map<string, string>;
}

async function runFeedLoop(config: PepysFeedConfig, run: FeedRun): Promise<void> {
  const loss = createLossLog(config);
  let failuresInARow = 0;

  while (!run.signal.aborted) {
    let reachedTail = false;

    await readOnce(config, run, loss, () => {
      reachedTail = true;
    });

    if (run.signal.aborted) {
      return;
    }

    failuresInARow = reachedTail ? 0 : failuresInARow + 1;

    await config.clock.sleep(pickRestartDelayMs(failuresInARow), run.signal);
  }
}

interface LossLog {
  readonly noteLost: (reason: string) => void;
  readonly noteReached: () => void;
}

const lossLogIntervalMs = 600_000;

// Logs a lost connection, and again every 10 minutes while pepys stays out of reach. It logs the
// return once.
function createLossLog(config: PepysFeedConfig): LossLog {
  let lastLoggedAtMs: number | null = null;

  return {
    noteLost: (reason) => {
      const nowMs = config.clock.now();

      if (lastLoggedAtMs === null || nowMs - lastLoggedAtMs >= lossLogIntervalMs) {
        config.log(`pepys feed: can't reach pepys, which will be tried again: ${reason}`);

        lastLoggedAtMs = nowMs;
      }
    },
    noteReached: () => {
      if (lastLoggedAtMs !== null) {
        config.log('pepys feed: reached pepys again');

        lastLoggedAtMs = null;
      }
    },
  };
}

// One read from the start, with a session of its own, which is closed whatever the outcome.
async function readOnce(
  config: PepysFeedConfig,
  run: FeedRun,
  loss: LossLog,
  noteReachedTail: () => void,
): Promise<ReadOutcome> {
  const session = createFeedSession({
    repos: config.repos,
    clock: config.clock,
    log: config.log,
    deliver: run.deliver,
    refusedLogged: run.refusedLogged,
    signal: run.signal,
  });

  const outcome = await readPepysFeed(
    config,
    {
      applyMessages: session.applyMessages,
      reachTail: () => {
        session.reachTail();
        loss.noteReached();

        noteReachedTail();
      },
    },
    run.signal,
  );

  await session.close();

  if (outcome.kind === 'unreachable' && !run.signal.aborted) {
    loss.noteLost(outcome.reason);
  }

  return outcome;
}
