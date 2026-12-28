import { end } from '@boxxy/kit';
import type { AnyStep, StepHandle, Verdict } from '@boxxy/kit';
import { runBuild } from './run-build.ts';
import type { BuildProgress, BuildRun, BuildSteps, BuildTools } from './types.ts';

// Runs a build that ends `unresolved` at each point where it would otherwise wait for the owner:
// a report that asks him something, a hold, or a run with no attempts left. The build gets no
// message, so it never goes ahead on an answer.
export async function runBuildToEnd(target: BuildRun): Promise<Verdict> {
  const ended = Promise.withResolvers<Verdict>();

  const endItem = (cause: string, reason: string | null = null): void => {
    ended.resolve(endUnresolved(target.progress, cause, reason));
  };

  const watchRuns = <S extends AnyStep>(step: StepHandle<S>): StepHandle<S> => ({
    start: (key, input, options) => {
      const run = step.start(key, input, options);
      const state = run.state();

      // a run in either state never resolves, so the item would hold on it
      if (state === 'used-up') {
        endItem(`attempts used up: ${key}`);
      } else if (state === 'cancelled') {
        endItem(`run cancelled: ${key}`);
      }

      return run;
    },
  });

  // Each step and report is listed by name, so a new one fails the type check until it is sorted here.
  const steps: BuildSteps = {
    design: watchRuns(target.steps.design),
    build: watchRuns(target.steps.build),
    review: watchRuns(target.steps.review),
    changedPaths: watchRuns(target.steps.changedPaths),
    merge: watchRuns(target.steps.merge),
  };

  const endingReports: BuildTools['reports'] = {
    designWanted: {
      send: () => {
        endItem('attended design wanted');
      },
    },
    goAheadNeeded: {
      send: (_key, value) => {
        const reason =
          value.paths.length === 0
            ? 'GitHub cut the list of changed paths short'
            : `owner-held paths changed: ${value.paths.join(', ')}`;

        endItem('go-ahead needed', reason);
      },
    },
    rulingNeeded: {
      send: (_key, value) => {
        target.progress.findings = value.findings;

        endItem(`rounds used up: ${value.cause}`);
      },
    },
    buildBlocked: {
      send: (_key, value) => {
        endItem(`build blocked: ${value.cause}`, value.reason);
      },
    },
    landed: target.tools.reports.landed,
  };

  const tools: BuildTools = {
    items: target.tools.items,
    reports: endingReports,
    messages: {
      next: (name) => {
        endItem(`message wanted: ${name}`);

        return new Promise<never>(() => {});
      },
    },
  };

  const verdict = await Promise.race([ended.promise, runBuild({ ...target, steps, tools })]);

  return verdict.kind === 'hold' ? endUnresolved(target.progress, verdict.reason, null) : verdict;
}

// `reason` says more about the cause, such as the builder's own words.
function endUnresolved(progress: BuildProgress, cause: string, reason: string | null): Verdict {
  return end('unresolved', {
    cause,
    reason,
    pullRequest: progress.pullRequest,
    findings: [...progress.findings],
  });
}
