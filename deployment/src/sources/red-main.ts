import { defineSource } from '@boxxy/kit';
import { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import { renderRedMainBody } from './render-red-main-body.ts';

// the workflows whose failure on main files a bug, with the name each one's bug gives it
const watchedWorkflows: ReadonlyMap<string, string> = new Map([
  ['.github/workflows/main.yml', 'Main'],
  ['.github/workflows/host.yml', 'Host'],
]);

const redMainAcceptance =
  'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.';

// Files an urgent bug for a break of a repo's main, unless a bug of that break is open. A break
// starts at the first failed run after a passing one. Each workflow breaks apart from the others, and
// so do its push and scheduled runs.
export const redMain = defineSource({
  name: 'red-main',
  on: workflowFailing,
  file: (fired) => {
    const payload = fired.payload;
    const workflow = watchedWorkflows.get(payload.workflowPath);

    // every failure of one break shares this start; two workflows of one push can fail at one time
    const breakKey = `red-main/${payload.repository}/${workflow}/${payload.event}/${payload.failingSince}/`;

    if (workflow === undefined || fired.live.some((key) => key.startsWith(breakKey))) {
      return [];
    }

    return [
      {
        key: `${breakKey}${payload.runID}/${payload.runAttempt}`,
        type: 'bug',
        title: `${workflow} is failing in ${payload.repository}`,
        body: renderRedMainBody(workflow, payload),
        fields: {
          repo: payload.repository,
          urgent: true,
          acceptance: [redMainAcceptance],
          endsUnresolved: true,
        },
      },
    ];
  },
});
