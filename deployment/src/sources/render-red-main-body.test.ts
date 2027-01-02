import { expect, test } from 'bun:test';
import { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import { renderRedMainBody } from './render-red-main-body.ts';

function setupTest() {
  return { renderBody: renderRedMainBody };
}

test('it links the run and the commits since the last passing one', () => {
  const ctx = setupTest();

  const payload = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const instructions = `
## For triage

Look only, and be quick: change nothing, and leave the fix to the builder. Find the newest run of the
Main workflow for the push event on the default branch. When you can't read the runs or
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

Acceptance: The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.
`;

  const body = ctx.renderBody(
    'Main',
    workflowFailing.payload.parse({
      ...payload,
      lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    }),
  );

  expect(body).toBe(`Main failed on push: https://github.com/wren/kite/actions/runs/50103693619
Commits since it last passed: https://github.com/wren/kite/compare/f8d0957...a4c8d84
${instructions}`);
});

test('it leaves out the compare line when no run has passed', () => {
  const ctx = setupTest();

  const payload = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const instructions = `
## For triage

Look only, and be quick: change nothing, and leave the fix to the builder. Find the newest run of the
Main workflow for the push event on the default branch. When you can't read the runs or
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

Acceptance: The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.
`;

  const body = ctx.renderBody(
    'Main',
    workflowFailing.payload.parse({ ...payload, lastPassingSHA: null }),
  );

  expect(body).toBe(`Main failed on push: https://github.com/wren/kite/actions/runs/50103693619
${instructions}`);
});
