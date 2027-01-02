import type { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import type { z } from 'zod';

type WorkflowFailing = z.output<(typeof workflowFailing)['payload']>;

const shortSHALength = 7;

const redMainAcceptance =
  'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.';

// The body of the idea a break files. Triage reads all of it, and the bug it files keeps the links,
// the builder's section and the acceptance line.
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

## For triage

Look only, and be quick: change nothing, and leave the fix to the builder. Find the newest run of the
${workflow} workflow for the ${payload.event} event on the default branch. When you can't read the runs or
their logs, work from the checks of the newest commits on that branch, and the commits since the
workflow last passed.

End with the first of these that fits:

- \`declined\`, when the jobs that failed have passed in a newer run, or when a merged pull request or a
  person's open one already fixes the break. Name the pull request that fixes it when there is one,
  and give a null \`pullRequest\` when there is none.
- \`duplicate\`, when another open item already covers the break.
- \`accepted\` as a \`bug\`, when an open pull request by the \`zgeoff-agents\` app fixes the break, so the
  builder takes that one over.
- \`split\` with one part in that repo, when the cause is in another repo in \`managedRepos\`.
- \`needs-owner\` with the one thing the owner has to do, when no code change can fix the break, such
  as an expired credential or a provider outage.
- \`accepted\` as a \`bug\` otherwise, with the cause written down.

When you end \`accepted\`, set \`urgent\` to true when the break blocks deploys or merges, and to false
otherwise, such as for one flaky test.

Keep the break's instructions in what you file. A \`bug\` keeps the links above and the whole of "For
the builder" in its body, and the acceptance line in its acceptance criteria. A part of a \`split\`
keeps all of these in its body, with the cause and the paragraph above on \`urgent\`, so that its own
triage sets it too.

## For the builder

Get main passing again. Read the failed jobs' logs first. Then fix the cause or revert the commit
that broke it, whichever gets main passing sooner.

- When the job failed by chance, fix what makes it unreliable. A rerun alone doesn't finish this bug.
- Run the failed jobs' commands yourself before you finish, where your machine can run them.
- When only main can run a failed job, say so in your evidence, with what you checked instead, and
  end with \`built\`. The next run on main tests the fix.
- When an open pull request by the \`zgeoff-agents\` app already fixes this, take it over. Work on its
  branch, and fix what holds it up, such as a red check, a conflict or an open finding. Push to that
  branch, and open no pull request of your own. End with \`built\`, naming that pull request.
- When you end with \`blocked\` and know of a pull request for this bug, yours or one you found, name it
  in the outcome's \`pullRequest\`.
- boxxy asks the owner nothing about this bug. When you end with \`blocked\`, or when your fix can't
  merge, the bug ends, and the next failed run on main files a new one.

Acceptance: ${redMainAcceptance}
`;
}
