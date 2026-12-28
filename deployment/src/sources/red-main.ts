import { defineSource } from '@boxxy/kit';
import { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import { renderRedMainBody } from './render-red-main-body.ts';

const mainWorkflow = '.github/workflows/main.yml';

const redMainAcceptance =
  'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.';

// Files an urgent bug for a break of a repo's main, unless a bug of that break is open. A break
// starts at the first failed run after a passing one, and push and scheduled runs break apart.
export const redMain = defineSource({
  name: 'red-main',
  on: workflowFailing,
  file: (fired) => {
    const payload = fired.payload;

    // every failure of one break shares this start
    const breakKey = `red-main/${payload.repository}/${payload.event}/${payload.failingSince}/`;

    if (
      payload.workflowPath !== mainWorkflow ||
      fired.live.some((key) => key.startsWith(breakKey))
    ) {
      return [];
    }

    return [
      {
        key: `${breakKey}${payload.runID}/${payload.runAttempt}`,
        type: 'bug',
        title: `Main is failing in ${payload.repository}`,
        body: renderRedMainBody(payload),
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
