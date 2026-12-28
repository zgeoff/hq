import type { Delivered, Feed } from '@boxxy/kit/server';
import { match } from 'ts-pattern';
import { buildAlertKey } from '../build-alert-key.ts';
import { collectClearedItems } from './collect-cleared-items.ts';
import type { ClearedItem } from './collect-cleared-items.ts';
import { collectDueAlerts } from './collect-due-alerts.ts';
import { createBoxxyItems } from './create-boxxy-items.ts';
import type { BoxxyItems, ItemCall } from './create-boxxy-items.ts';
import { pickClearAction } from './pick-clear-action.ts';
import { readGrafanaAlerts } from './read-grafana-alerts.ts';
import type { AlertFeedConfig, AlertFiringPayload } from './types.ts';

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
        grafanaOutage: createOutageLog(config, {
          down: "can't read Grafana",
          up: 'read Grafana again',
        }),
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
  readonly boxxyOutage: OutageLog;
}

const pollIntervalMs = 60_000;

async function runFeedLoop(run: FeedRun): Promise<void> {
  while (!run.signal.aborted) {
    const startedAtMs = run.config.clock.now();

    await runPoll(run);

    if (run.signal.aborted) {
      return;
    }

    // each poll starts a minute after the last one started, however long that one took
    await run.config.clock.sleep(
      Math.max(0, startedAtMs + pollIntervalMs - run.config.clock.now()),
      run.signal,
    );
  }
}

// One read of Grafana: files each alert that has fired long enough, then ends or tells each open
// item whose alert no longer fires. A failed read acts on no item.
async function runPoll(run: FeedRun): Promise<void> {
  const read = await readGrafanaAlerts(run.config, run.signal);

  if (read.kind === 'unreachable') {
    if (!run.signal.aborted) {
      run.grafanaOutage.noteDown(read.reason);
    }

    return;
  }

  run.grafanaOutage.noteUp();

  run.config.log(
    `alert feed: read Grafana, ${read.alerts.length + read.skipped.length + read.held.length} agent alerts firing`,
  );

  for (const skipped of read.skipped) {
    logOnce(run, `alert feed: can't file ${skipped.key ?? 'an alert'}: ${skipped.reason}`);
  }

  for (const alert of collectDueAlerts(read.alerts, run.config.clock.now())) {
    if (run.signal.aborted) {
      return;
    }

    await deliverAlert(run, alert);
  }

  // an alert with no key could be any item's, so no item reads as cleared until it has one
  if (read.skipped.some((skipped) => skipped.key === null)) {
    return;
  }

  const firingKeys = new Set([
    ...read.alerts.map((alert) => buildAlertKey(alert)),
    ...read.skipped.map((skipped) => skipped.key).filter((key) => key !== null),
    ...read.held,
  ]);

  await runClears(run, firingKeys);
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
        `alert feed: boxxy takes ${buildAlertKey(alert)} on a later read: ${retry.reason}`,
      );
    })
    .with({ kind: 'refused' }, (refused) => {
      logOnce(run, `alert feed: boxxy refused ${buildAlertKey(alert)}: ${refused.reason}`);
    })
    .exhaustive();
}

async function runClears(run: FeedRun, firingKeys: ReadonlySet<string>): Promise<void> {
  const live = await run.boxxy.listLive();

  if (live.kind === 'failed') {
    run.boxxyOutage.noteDown(live.reason);

    return;
  }

  if (live.kind === 'ended') {
    return;
  }

  run.boxxyOutage.noteUp();

  for (const cleared of collectClearedItems(live.value, firingKeys)) {
    if (run.signal.aborted) {
      return;
    }

    await runClear(run, cleared);
  }
}

const closeReason = 'Its alert stopped firing in Grafana before a run started.';

// Closes an item whose alert cleared before a run started, and tells one whose run has started.
async function runClear(run: FeedRun, cleared: ClearedItem): Promise<void> {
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
        clearedAt: new Date(run.config.clock.now()).toISOString(),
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

interface OutageLines {
  readonly down: string;
  readonly up: string;
}

const outageLogIntervalMs = 600_000;

// Logs a failure, and again every 10 minutes while it lasts, then logs the return once.
function createOutageLog(config: AlertFeedConfig, lines: OutageLines): OutageLog {
  let loggedAtMs: number | null = null;

  return {
    noteDown: (reason) => {
      const nowMs = config.clock.now();

      if (loggedAtMs === null || nowMs - loggedAtMs >= outageLogIntervalMs) {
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
