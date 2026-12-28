import type { ProcessBody } from '@boxxy/kit/server';
import { hostProcess } from '@boxxy/worker-process/server';
import type { WorkerProcessDependencies } from '@boxxy/worker-process/server';
import { noslopReview } from '../noslop-review.ts';
import { buildNoslopCheckCommand } from './build-noslop-check-command.ts';
import { buildNoslopCommand } from './build-noslop-command.ts';
import { readNoslopResult } from './read-noslop-result.ts';
import { runNoslopCommand } from './run-noslop-command.ts';

export interface NoslopConfig {
  // noslop's whole environment: `PATH`, the App's three `NOSLOP_GITHUB_APP_` keys, and the
  // sign-in of the model adapter noslop's config names, such as `CODEX_HOME`
  readonly env: Readonly<Record<string, string>>;
}

// starts noslop's check after each review; pass the process worker's own `spawn`
export type NoslopDependencies = Pick<WorkerProcessDependencies, 'spawn'>;

export function buildNoslopReviewBody(
  config: NoslopConfig,
  dependencies: NoslopDependencies,
): ProcessBody {
  return hostProcess(noslopReview, {
    command: buildNoslopCommand,
    env: () => config.env,
    outcome: (folder, exit) =>
      readNoslopResult(exit, (repo, number) =>
        runNoslopCommand(
          buildNoslopCheckCommand(repo, number),
          { folder, env: config.env },
          dependencies.spawn,
        ),
      ),
  });
}
