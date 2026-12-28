import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ProcessExit, ProcessOutcome } from '@boxxy/kit/server';
import type { WorkerProcessDependencies } from '@boxxy/worker-process/server';
import type { z } from 'zod';
import type { review } from '../review.ts';
import { buildNoslopCheckCommand } from './build-noslop-check-command.ts';
import { parseNoslopReview, readNoslopOutcome } from './read-noslop-result.ts';
import type { ParsedNoslopReview } from './read-noslop-result.ts';
import { runNoslopCommand } from './run-noslop-command.ts';

export interface FinishScope {
  readonly input: z.output<typeof review.input>;

  // the environment of `noslop post` and `noslop check`: `PATH` and the App's keys
  readonly env: Readonly<Record<string, string>>;
  readonly spawn: WorkerProcessDependencies['spawn'];
  readonly isStopped: () => boolean;
}

export type FinishedReview =
  | ({ readonly kind: 'done' } & ProcessOutcome<typeof review>)
  | { readonly kind: 'stopped' };

// what `noslop post` prints, with exit 0, when a review of a newer push replaced this one
const replacedPattern =
  /^noslop post: skipped .*, because a review of a newer push to .* replaced it$/mu;

// Posts the result of the imp's review from here, where the App's keys are, then reads the outcome
// as the `proc` path does. A result the imp printed is untrusted: it must name the step's own pull
// request and head, and `noslop post` verifies the head and config against GitHub.
export async function finishNoslopImpReview(
  exit: ProcessExit,
  scope: FinishScope,
): Promise<FinishedReview> {
  const input = scope.input;
  const parsed = parseNoslopReview(exit.stdout);

  // a failed or unreadable review posts nothing, and the reader says why it failed
  if (exit.code !== 0 || parsed.kind === 'unread') {
    const outcome = await readNoslopOutcome(parsed, exit, () => {
      throw new Error('a failed review reaches no check');
    });

    return { kind: 'done', ...outcome };
  }

  const mismatch = pickMismatch(parsed, input);

  if (mismatch !== null) {
    return buildFailure(mismatch, parsed);
  }

  const folder = await mkdtemp(path.join(tmpdir(), 'noslop-imp-'));

  const place = { folder, env: scope.env };

  try {
    const file = path.join(folder, 'result.json');

    await writeFile(file, exit.stdout);

    // the last step before the post, with no wait between them
    if (scope.isStopped()) {
      return { kind: 'stopped' };
    }

    const posted = await runNoslopCommand(['noslop', 'post', file], place, scope.spawn);

    if (posted.code !== 0) {
      const lastLine = posted.stderr.trim().split('\n').at(-1) ?? '';
      const reason = `noslop post exited ${posted.code}. Its last error line: ${lastLine}`;

      return buildFailure(reason, parsed);
    }

    if (replacedPattern.test(posted.stdout)) {
      return buildFailure(
        `a review of a newer push replaced the review of ${parsed.head}, so noslop did not post it`,
        parsed,
      );
    }

    const outcome = await readNoslopOutcome(parsed, exit, () =>
      runNoslopCommand(
        buildNoslopCheckCommand(input.pullRequest.repo, input.pullRequest.number),
        place,
        scope.spawn,
      ),
    );

    return { kind: 'done', ...outcome };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return buildFailure(reason, parsed);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function pickMismatch(
  parsed: ParsedNoslopReview,
  input: z.output<typeof review.input>,
): string | null {
  const repo = input.pullRequest.repo;
  const number = input.pullRequest.number;

  if (parsed.repo !== repo || parsed.number !== number) {
    return `the result names the pull request ${parsed.repo}#${parsed.number}, not ${repo}#${number}`;
  }

  return parsed.head === input.head
    ? null
    : `the result names the head ${parsed.head}, not ${input.head}`;
}

function buildFailure(reason: string, parsed: ParsedNoslopReview): FinishedReview {
  return { kind: 'done', result: { outcome: 'failed', value: { reason } }, usage: parsed.usage };
}
