import type { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import type { z } from 'zod';

type WorkflowFailing = z.output<(typeof workflowFailing)['payload']>;

const shortSHALength = 7;

export function renderRedMainBody(workflow: string, payload: WorkflowFailing): string {
  const lines = [`${workflow} failed on ${payload.event}: ${payload.runURL}`];

  if (payload.lastPassingSHA !== null) {
    const from = payload.lastPassingSHA.slice(0, shortSHALength);
    const to = payload.headSHA.slice(0, shortSHALength);

    lines.push(
      `Commits since it last passed: https://github.com/${payload.repository}/compare/${from}...${to}`,
    );
  }

  return `${lines.join('\n')}

Get main passing again. Read the failed jobs' logs first. Then fix the cause or revert the commit
that broke it, whichever gets main passing sooner.

- When the job failed by chance, fix what makes it unreliable. A rerun alone doesn't finish this bug.
- Run the failed jobs' commands yourself before you finish, where your machine can run them.
- When only main can run a failed job, say so in your evidence, with what you checked instead, and
  end with \`built\`. The next run on main tests the fix.
- When an open pull request by the \`zgeoff-agents\` app already fixes this, take it over. Work on its
  branch, and fix what holds it up, such as a red check, a conflict or an open finding. Push to that
  branch, and open no pull request of your own. End with \`built\`, naming that pull request.
- When a person's open pull request already fixes this, or main passes again and you find nothing to
  fix, end with \`blocked\` and say so.
- When you end with \`blocked\` and know of a pull request for this bug, yours or one you found, name it
  in the outcome's \`pullRequest\`.
- boxxy asks the owner nothing about this bug. When you end with \`blocked\`, or when your fix can't
  merge, the bug ends, and the next failed run on main files a new one.
`;
}
