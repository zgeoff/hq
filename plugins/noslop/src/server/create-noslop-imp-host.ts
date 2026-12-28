import type { Reading, StartOutcome, StartRequest, Usage, WorkerPort } from '@boxxy/model';
import { ignoreRejection } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { review } from '../review.ts';
import { buildImpGrants } from './build-imp-grants.ts';
import type { NoslopModel } from './build-imp-grants.ts';
import { buildImpName } from './build-imp-name.ts';
import { buildImpReviewCommand } from './build-imp-review-command.ts';
import { collectStrayImps } from './collect-stray-imps.ts';
import { finishNoslopImpReview } from './finish-noslop-imp-review.ts';
import { readImpOutput } from './read-imp-output.ts';
import type { ImpCall, ImpGrant, ImpHost, ImpProcess, Spawn } from './types.ts';

export interface NoslopImpHostConfig {
  readonly image: string;

  // the `owner/name` repos the worker may review
  readonly repos: readonly string[];

  // the repos noslop's config comes from, which a review reads beside its own
  readonly configRepos: readonly string[];

  // both are granted, so a change of adapter in noslop's config needs no deploy
  readonly models: { readonly codex: NoslopModel; readonly claude: NoslopModel };

  // the environment of `noslop post` and `noslop check`, and of nothing else: `PATH` and the App's
  // three `NOSLOP_GITHUB_APP_` keys
  readonly appEnv: Readonly<Record<string, string>>;
}

export interface NoslopImpHostDependencies {
  readonly clock: Pick<Clock, 'now' | 'schedule'>;
  readonly spawn: Spawn;

  // takes each line about an imp the worker could not list or remove
  readonly log: (message: string) => void;
}

// what the worker keeps of an attempt, from before its imp exists
interface Attempt {
  readonly imp: string;
  stopped: boolean;
  command: ImpProcess | null;
  reading: Reading;
}

// the impd project that holds the reviews' imps, and nothing else
const project = 'reviews';
const memoryMib = 2048;

// the RAM impd keeps outside its huge page pool; with a higher limit, impd refuses the imp while the
// pool is in use, and the review waits
const maxMemoryMib = 3072;
const sweepIntervalMs = 10 * 60 * 1000;
const unavailable: Usage = { kind: 'unavailable' };
const stoppedReason = 'the attempt was stopped';

// the kinds of reading each kind may move to, so an ended attempt keeps its first end
const readingMoves: Readonly<Record<Reading['kind'], readonly Reading['kind'][]>> = {
  going: ['going', 'done', 'failed', 'not-now'],
  done: [],
  failed: [],
  gone: [],
  'not-now': [],
};

// The `noslop-imp` worker's port. Each attempt is one imp that runs one review. The worker keeps its
// attempts in memory, so after a restart every attempt reads `gone`, and the sweep that runs at
// start removes the imps an earlier process left.
export function createNoslopImpHost(
  impHost: ImpHost,
  config: NoslopImpHostConfig,
  dependencies: NoslopImpHostDependencies,
): WorkerPort {
  const starts = new Map<string, Promise<StartOutcome>>();
  const attempts = new Map<string, Attempt>();

  // A removal that fails leaves the imp to the next sweep.
  const removeImp = async (name: string, id?: string): Promise<ImpCall<null>> => {
    const removal = await impHost.removeImp(`${project}/${name}`, id);

    if (removal.kind !== 'done') {
      dependencies.log(
        `noslop-imp: could not remove the imp ${project}/${name}: ${removal.reason}`,
      );
    }

    return removal;
  };

  const collectLiveImps = (): ReadonlySet<string> =>
    new Set(
      [...attempts.values()]
        .filter((attempt) => attempt.reading.kind === 'going')
        .map((attempt) => attempt.imp),
    );

  const removeStrayImps = async (): Promise<void> => {
    const listed = await impHost.listImps();

    if (listed.kind !== 'done') {
      dependencies.log(`noslop-imp: could not list the imps to sweep: ${listed.reason}`);

      return;
    }

    // read after the list, because an attempt is live from before its imp exists
    for (const stray of collectStrayImps(listed.value, project, collectLiveImps())) {
      // an attempt can take this name at any time, so the removal names the listed imp by its ID
      await removeImp(stray.name, stray.id);
    }
  };

  const runSweep = async (): Promise<void> => {
    try {
      await removeStrayImps();
    } finally {
      // the next pass starts one interval after this one ends, so passes never overlap
      dependencies.clock.schedule(startSweep, sweepIntervalMs);
    }
  };

  const startSweep = (): void => {
    ignoreRejection(runSweep(), 'a failed sweep leaves the imps to the next one');
  };

  startSweep();

  const writeReading = (attempt: Attempt, reading: Reading): void => {
    if (readingMoves[attempt.reading.kind].includes(reading.kind)) {
      attempt.reading = reading;
    }
  };

  const runReview = async (
    attempt: Attempt,
    command: ImpProcess,
    input: z.output<typeof review.input>,
  ): Promise<void> => {
    try {
      const output = await readImpOutput(command, () => {
        writeReading(attempt, {
          kind: 'going',
          lastActivityAt: dependencies.clock.now(),
          usage: unavailable,
        });
      });

      // the imp's work is over, whatever it printed
      const removal = await removeImp(attempt.imp);

      // impd going away under a review is no fault of the work
      if (output.kind === 'lost' && removal.kind === 'unavailable') {
        writeReading(attempt, {
          kind: 'not-now',
          reason: `the worker lost impd during the review: ${output.reason}`,
          usage: unavailable,
        });

        return;
      }

      if (output.kind !== 'exit') {
        const reason = match(output)
          .with(
            { kind: 'signal' },
            (ended) => `noslop's review ended on the signal ${ended.signal}`,
          )
          .with(
            { kind: 'too-long' },
            (ended) => `noslop's review printed more than ${ended.maxBytes} bytes`,
          )
          .with({ kind: 'lost' }, (lost) => `the worker lost noslop's review: ${lost.reason}`)
          .exhaustive();

        writeReading(attempt, {
          kind: 'done',
          outcome: 'failed',
          value: { reason },
          usage: unavailable,
        });

        return;
      }

      const finished = await finishNoslopImpReview(output.exit, {
        input,
        env: config.appEnv,
        spawn: dependencies.spawn,
        isStopped: () => attempt.stopped,
      });

      if (finished.kind === 'done') {
        writeReading(attempt, {
          kind: 'done',
          outcome: finished.result.outcome,
          value: finished.result.value,
          usage: finished.usage ?? unavailable,
        });
      }
    } catch (error) {
      writeReading(attempt, {
        kind: 'failed',
        reason: error instanceof Error ? error.message : String(error),
        usage: unavailable,
      });

      await removeImp(attempt.imp);
    }
  };

  // Creates the attempt's imp, grants it its secrets and starts its review. Answers the refusal
  // of the first step that fails.
  const startImp = async (
    attempt: Attempt,
    input: z.output<typeof review.input>,
    grants: readonly ImpGrant[],
  ): Promise<StartOutcome | null> => {
    const imp = `${project}/${attempt.imp}`;

    const account = await impHost.readCodexAccount(config.models.codex.secret);

    // a secret impd won't list leaves the review to report its own failed call
    if (account.kind === 'unavailable') {
      return buildRefusal(account);
    }

    const steps: (() => Promise<ImpCall<null>>)[] = [
      // an earlier process can have left this attempt's imp, and impd refuses a second of its name
      () => removeImp(attempt.imp),
      () =>
        impHost.createImp({
          project,
          name: attempt.imp,
          image: config.image,
          memoryMib,
          maxMemoryMib,
          backup: false,
          egress: 'none',
        }),
      ...grants.map((grant) => () => impHost.grantSecret(imp, grant)),
    ];

    for (const step of steps) {
      if (attempt.stopped) {
        return { kind: 'refused', cause: 'other', reason: stoppedReason };
      }

      const answer = await step();

      if (answer.kind !== 'done') {
        return buildRefusal(answer);
      }
    }

    if (attempt.stopped) {
      return { kind: 'refused', cause: 'other', reason: stoppedReason };
    }

    const accountID = account.kind === 'done' ? account.value : null;
    const command = buildImpReviewCommand(input, accountID);

    const started = await impHost.startCommand(imp, command);

    if (started.kind !== 'done') {
      return buildRefusal(started);
    }

    attempt.command = started.value;

    if (attempt.stopped) {
      started.value.close();

      return { kind: 'refused', cause: 'other', reason: stoppedReason };
    }

    ignoreRejection(
      runReview(attempt, started.value, input),
      "a failure becomes the attempt's failed reading",
    );

    return null;
  };

  const runStart = async (request: StartRequest): Promise<StartOutcome> => {
    const parsed = review.input.safeParse(request.input);

    if (!parsed.success) {
      return { kind: 'refused', cause: 'other', reason: 'the run is not a review' };
    }

    const input = parsed.data;
    const named = input.pullRequest.repo;

    // GitHub takes any case of a repo's name, so the review runs under the configured one
    const repo = config.repos.find((listed) => listed.toLowerCase() === named.toLowerCase());

    if (repo === undefined) {
      return { kind: 'refused', cause: 'other', reason: `the worker reviews no repo ${named}` };
    }

    const grants = buildImpGrants({ repo, configRepos: config.configRepos, models: config.models });

    if (grants.kind === 'refused') {
      return { kind: 'refused', cause: 'other', reason: grants.reason };
    }

    const attempt: Attempt = {
      imp: buildImpName(request.attemptId),
      stopped: false,
      command: null,
      reading: { kind: 'going', lastActivityAt: dependencies.clock.now(), usage: unavailable },
    };

    attempts.set(request.attemptId, attempt);

    const refusal = await startImp(attempt, input, grants.grants);

    if (refusal !== null) {
      attempts.delete(request.attemptId);

      await removeImp(attempt.imp);

      return refusal;
    }

    return {
      kind: 'started',
      session: request.attemptId,
      recorded: { repo, imp: attempt.imp },
    };
  };

  const stopAttempt = (attempt: Attempt): Promise<ImpCall<null>> => {
    attempt.stopped = true;

    writeReading(attempt, { kind: 'failed', reason: stoppedReason, usage: unavailable });
    attempt.command?.close();

    return removeImp(attempt.imp);
  };

  return {
    start: (request) => {
      const known = starts.get(request.attemptId);

      if (known !== undefined) {
        return known;
      }

      const started = runStart(request);

      starts.set(request.attemptId, started);

      return started;
    },

    read: (attempt) =>
      Promise.resolve(attempts.get(attempt.attemptId)?.reading ?? { kind: 'gone' }),

    stop: async (hosted) => {
      const attempt = attempts.get(hosted.attemptId);

      if (attempt === undefined) {
        return 'absent';
      }

      // A failed removal is left to the sweep, so the stop never throws: after a throw at the time
      // limit, boxxy reads `failed` and settles the attempt as failed, which its recipe retries.
      await stopAttempt(attempt);

      return 'stopped';
    },

    forget: async (hosted) => {
      const start = starts.get(hosted.attemptId);

      if (start === undefined) {
        return 'absent';
      }

      const attempt = attempts.get(hosted.attemptId);

      if (attempt !== undefined) {
        await stopAttempt(attempt);
      }

      // a start still going can make the imp after that removal, so the last one follows its end
      await start;

      const imp = buildImpName(hosted.attemptId);

      const removal = await removeImp(imp);

      // boxxy sends a forget that throws again, so it never answers for an imp still there
      if (removal.kind !== 'done') {
        throw new Error(`could not remove the imp ${project}/${imp}: ${removal.reason}`);
      }

      attempts.delete(hosted.attemptId);
      starts.delete(hosted.attemptId);

      return 'forgotten';
    },
  };
}

type ImpFailure = Exclude<ImpCall<unknown>, { readonly kind: 'done' }>;

// impd out of reach or out of room returns the attempt, which then spends nothing
function buildRefusal(answer: ImpFailure): StartOutcome {
  return {
    kind: 'refused',
    cause: answer.kind === 'unavailable' ? 'not-now' : 'other',
    reason: answer.reason,
  };
}
