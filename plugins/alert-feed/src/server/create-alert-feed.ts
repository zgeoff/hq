import type { Delivered, Feed } from '@boxxy/kit/server';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { alertKey } from '../alert-key.ts';
import { collectDueClears } from './collect-due-clears.ts';
import { createBoxxyItems } from './create-boxxy-items.ts';
import type { BoxxyItems, ItemCall } from './create-boxxy-items.ts';
import { pickClearAction } from './pick-clear-action.ts';
import { pickPollPlan } from './pick-poll-plan.ts';
import { readGrafanaAlerts } from './read-grafana-alerts.ts';
import type { AlertFeedConfig, AlertFiringPayload, ClearWait, DueClear } from './types.ts';

// The feed of `alert-firing`. `start` returns at once, and the feed reads Grafana each minute until
// `stop`.
export function createAlertFeed(config: AlertFeedConfig): Feed {
  return {
    start: (deliver) => {
      const stopped = new AbortController();

      const running = runFeedLoop({
        config,
        boxxy: createBoxxyItems(config),
        deliver,
        signal: stopped.signal,
        loggedOnce: new Set(),
        clearsHeld: { reason: null },
        clearWait: { readAtMs: null, missing: new Map() },
        grafanaOutage: createOutageLog(config, {
          down: "can't read Grafana",
          up: 'read Grafana again',
        }),
        ruleOutage: createOutageLog(
          config,
          { down: "can't read a Grafana rule", up: 'read Grafana rules again' },
          null,
        ),
        boxxyOutage: createOutageLog(config, {
          down: "can't list boxxy's items",
          up: "listed boxxy's items again",
        }),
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

interface OutageLog {
  readonly noteDown: (reason: string) => void;
  readonly noteUp: () => void;
}

interface FeedRun {
  readonly config: AlertFeedConfig;
  readonly boxxy: BoxxyItems;
  readonly deliver: (payload: unknown) => Promise<Delivered>;
  readonly signal: AbortSignal;

  // each line of a refusal or a skip that the feed has logged, so it logs each once
  readonly loggedOnce: Set<string>;
  readonly grafanaOutage: OutageLog;
  readonly ruleOutage: OutageLog;
  readonly boxxyOutage: OutageLog;
  clearWait: ClearWait;

  // why the feed ends and tells no item, or null while it does
  readonly clearsHeld: { reason: string | null };
}

const pollIntervalMs = 60_000;

async function runFeedLoop(run: FeedRun): Promise<void> {
  while (!run.signal.aborted) {
    const startedAtMs = run.config.clock.now();

    const polled = await toSettledResult(runPoll(run));

    if (run.signal.aborted) {
      return;
    }

    if (polled.status === 'rejected') {
      // the time across a read that broke off proves no absence
      run.clearWait = { ...run.clearWait, readAtMs: null };

      run.config.log(
        `alert feed: a read failed, which the next read tries again: ${describeError(polled.reason)}`,
      );
    }

    // each poll starts a minute after the last one started, however long that one took
    await run.config.clock.sleep(
      Math.max(0, startedAtMs + pollIntervalMs - run.config.clock.now()),
      run.signal,
    );
  }
}

// The feed lists the live items before it reads Grafana, so an item filed after the read began
// is never one it ends on that read.
async function runPoll(run: FeedRun): Promise<void> {
  const live = await run.boxxy.listLive();

  const liveItems = live.kind === 'done' ? live.value : null;

  if (live.kind === 'failed') {
    run.boxxyOutage.noteDown(live.reason);
  } else {
    run.boxxyOutage.noteUp();
  }

  const read = await readGrafanaAlerts(run.config, run.signal);

  if (read.kind === 'unreachable') {
    run.clearWait = collectDueClears(run.clearWait, liveItems, new Set(), null).wait;

    if (!run.signal.aborted) {
      run.grafanaOutage.noteDown(read.reason);
    }

    return;
  }

  run.grafanaOutage.noteUp();

  const readAtMs = run.config.clock.now();
  const plan = pickPollPlan(read, readAtMs);

  if (read.rules.kind === 'failed') {
    if (!run.signal.aborted) {
      run.ruleOutage.noteDown(read.rules.reason);
    }
  } else {
    if (read.rules.kind === 'done') {
      run.ruleOutage.noteUp();
    }

    run.config.log(`alert feed: read Grafana, ${plan.firing} agent alerts firing`);
  }

  const canConfirmClears =
    read.rules.kind !== 'failed' && plan.holdReason === null && liveItems !== null;

  const confirmingReadAtMs = canConfirmClears ? readAtMs : null;
  const clears = collectDueClears(run.clearWait, liveItems, plan.firingKeys, confirmingReadAtMs);

  run.clearWait = clears.wait;

  for (const line of plan.skipLines) {
    logOnce(run, line);
  }

  for (const alert of plan.due) {
    if (run.signal.aborted) {
      return;
    }

    await deliverAlert(run, alert);
  }

  noteClearsHeld(run, plan.holdReason);

  for (const cleared of clears.due) {
    if (run.signal.aborted) {
      return;
    }

    await runClear(run, cleared);
  }
}

function logOnce(run: FeedRun, line: string): void {
  if (!run.loggedOnce.has(line)) {
    run.loggedOnce.add(line);
    run.config.log(line);
  }
}

async function deliverAlert(run: FeedRun, alert: AlertFiringPayload): Promise<void> {
  const answer = await run.deliver(alert);

  match(answer)
    .with({ kind: 'filed' }, (filed) => {
      for (const item of filed.items) {
        run.config.log(`alert feed: filed an item for ${alert.alertname}: ${item}`);
      }
    })
    .with({ kind: 'retry' }, (retry) => {
      run.config.log(
        `alert feed: boxxy takes ${alertKey.build(alert)} on a later read: ${retry.reason}`,
      );
    })
    .with({ kind: 'refused' }, (refused) => {
      logOnce(run, `alert feed: boxxy refused ${alertKey.build(alert)}: ${refused.reason}`);
    })
    .exhaustive();
}

// Logs once when clears stop, with the reason, and once when they start again.
function noteClearsHeld(run: FeedRun, reason: string | null): void {
  if (reason !== null && run.clearsHeld.reason === null) {
    run.config.log(
      `alert feed: ends or tells no item until the next read with every key: ${reason}`,
    );
  }

  if (reason === null && run.clearsHeld.reason !== null) {
    run.config.log('alert feed: ends and tells items again, because every firing alert has a key');
  }

  run.clearsHeld.reason = reason;
}

const closeReason = 'Its alert stopped firing in Grafana before a run started.';

// Closes an item whose alert cleared before a run started, and tells one whose run has started.
async function runClear(run: FeedRun, cleared: DueClear): Promise<void> {
  const item = cleared.item;

  const progress = await run.boxxy.readProgress(item);

  if (progress.kind !== 'done') {
    logFailure(run, item, progress);

    return;
  }

  await match(pickClearAction(progress.value))
    .with('close', async () => {
      const closed = await run.boxxy.close(item, closeReason);

      logOutcome(run, item, closed, 'closed it, because its alert cleared before a run started');
    })
    .with('tell', async () => {
      const told = await run.boxxy.tellCleared(item, {
        alertname: cleared.alertname,
        fingerprint: cleared.fingerprint,
        startsAt: cleared.startsAt,
        clearedAt: new Date(cleared.firstMissingAtMs).toISOString(),
      });

      logOutcome(run, item, told, 'told it that its alert cleared');
    })
    .with('none', async () => {})
    .exhaustive();
}

function logFailure(run: FeedRun, item: string, call: ItemCall<unknown>): void {
  if (call.kind === 'failed') {
    run.config.log(
      `alert feed: can't act on ${item}, which the next read tries again: ${call.reason}`,
    );
  }
}

function logOutcome(run: FeedRun, item: string, call: ItemCall<unknown>, done: string): void {
  if (call.kind === 'done') {
    run.config.log(`alert feed: ${item}: ${done}`);
  }

  logFailure(run, item, call);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface OutageLines {
  readonly down: string;
  readonly up: string;
}

const outageLogIntervalMs = 600_000;

function createOutageLog(
  config: AlertFeedConfig,
  lines: OutageLines,
  repeatAfterMs: number | null = outageLogIntervalMs,
): OutageLog {
  let loggedAtMs: number | null = null;

  return {
    noteDown: (reason) => {
      const nowMs = config.clock.now();

      if (loggedAtMs === null || (repeatAfterMs !== null && nowMs - loggedAtMs >= repeatAfterMs)) {
        config.log(`alert feed: ${lines.down}, which the next read tries again: ${reason}`);

        loggedAtMs = nowMs;
      }
    },
    noteUp: () => {
      if (loggedAtMs !== null) {
        config.log(`alert feed: ${lines.up}`);

        loggedAtMs = null;
      }
    },
  };
}
