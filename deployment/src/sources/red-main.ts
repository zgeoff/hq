import { defineSource } from '@boxxy/kit';
import { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import { renderRedMainBody } from './render-red-main-body.ts';

// the name a bug gives a workflow with a name of its own; every other workflow goes by its file name
const workflowNames: ReadonlyMap<string, string> = new Map([
  ['.github/workflows/main.yml', 'Main'],
  ['.github/workflows/host.yml', 'Host'],
]);

const redMainAcceptance =
  'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.';

// Files an urgent bug for a break of any workflow on a repo's default branch, pushed or scheduled,
// unless a bug of that break is open. A break starts at the first failed run after a passing one.
// Each workflow breaks apart from the others, and so do its push and scheduled runs.
export const redMain = defineSource({
  name: 'red-main',
  on: workflowFailing,
  file: (fired) => {
    const payload = fired.payload;
    const workflow = nameWorkflow(payload.workflowPath);
    const breakStart = `${payload.event}/${payload.failingSince}/`;

    // every failure of one break shares this start; two workflows of one commit can fail at one time,
    // so the workflow's path keeps their breaks apart
    const breakKey = `red-main/${payload.repository}/${payload.workflowPath}/${breakStart}`;

    // the key a bug of this break was filed under before the path joined the key, while such a bug
    // stays open
    const namedBreakKey = workflowNames.has(payload.workflowPath)
      ? `red-main/${payload.repository}/${workflow}/${breakStart}`
      : null;

    if (
      fired.live.some(
        (key) =>
          key.startsWith(breakKey) || (namedBreakKey !== null && key.startsWith(namedBreakKey)),
      )
    ) {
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

function nameWorkflow(workflowPath: string): string {
  return workflowNames.get(workflowPath) ?? workflowPath.split('/').at(-1) ?? workflowPath;
}
