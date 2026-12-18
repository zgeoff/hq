# Red main

When a repo's Main workflow fails on its default branch, nothing starts work on it, and main can
stay broken for a day or more. A boxxy source in this deployment files an urgent bug for each broken
main, and the bug flow builds, reviews and merges the fix. The failures come from a new plug-in,
`@zgeoff/boxxy-pepys-feed`, which follows pepys's change feed. The owner steps in only when boxxy
holds the bug or asks for a go-ahead.

This design builds on three others:

- [item sources](https://github.com/zgeoff/boxxy/blob/main/docs/design/item-sources.md) in boxxy,
  which runs the source and starts the feed;
- [the change feed](https://github.com/zgeoff/pepys/blob/main/docs/design/pepys/change-feed.md) in
  pepys;
- [GitHub workflow status](https://github.com/zgeoff/pepys/blob/main/docs/design/github-workflow-status.md)
  in pepys, the table that the plug-in follows.

## Shape

```mermaid
flowchart LR
  main[Main run in a repo] -->|webhook| pepys
  pepys -->|change feed| plugin[boxxy-pepys-feed]
  plugin -->|workflow-failing| source[red-main source]
  source -->|urgent bug| flow[bug flow]
  flow -->|"build, review, merge"| main
```

## Contracts

Declare the event in the plug-in's main entry:

```ts
// @zgeoff/boxxy-pepys-feed
export const workflowFailing = {
  kind: 'event',
  name: 'workflow-failing',

  // one failing row of pepys's `github_workflow_status` table
  payload: z.object({
    repository: z.string(), // owner/name
    workflowPath: z.string(),
    event: z.enum(['push', 'schedule']),
    runID: z.number(),
    runAttempt: z.number(),
    runURL: z.string(),
    headSHA: z.string(),
    lastPassingSHA: z.string().nullable(),
    failingSince: z.string(),
  }),
} as const;

export const pepysFeedPlugin = definePlugin({
  name: 'boxxy-pepys-feed',
  events: [workflowFailing],
});
```

Add the server part to the owner's server install:

```ts
// @zgeoff/boxxy-pepys-feed/server
pepysFeed({
  url: 'http://pepys-api.example.test', // the base URL of pepys's private API
  repos: ['wren/kite'], // the install's one list of repos, which its merge job takes too
  fetch,
  clock,
  log, // (line: string) => void
});
// → a ServerPlugin with one feed, `workflow-failing`, which sends failures in `repos` alone
```

Declare the source in the deployment:

```ts
// deployment
export const redMain = defineSource({
  name: 'red-main',
  on: workflowFailing,
  file: ({ payload, live }) => {
    // every failure of one break shares this start
    const breakKey = `red-main/${payload.repository}/${payload.event}/${payload.failingSince}/`;

    if (payload.workflowPath !== mainWorkflow || live.some((key) => key.startsWith(breakKey))) {
      return [];
    }

    return [
      {
        key: `${breakKey}${payload.runID}/${payload.runAttempt}`,
        type: 'bug',
        title: `Main is failing in ${payload.repository}`,
        body: renderRedMainBody(payload),
        fields: { repo: payload.repository, urgent: true, acceptance: [redMainAcceptance] },
      },
    ];
  },
});

const mainWorkflow = '.github/workflows/main.yml';

const redMainAcceptance =
  'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.';
```

`renderRedMainBody` writes this text, and leaves out the second line when `lastPassingSHA` is null:

```text
Main failed on push: https://github.com/wren/kite/actions/runs/50103693619
Commits since it last passed: https://github.com/wren/kite/compare/f8d0957...a4c8d84

Get main passing again. Read the failed jobs' logs first. Then fix the cause or revert the commit
that broke it, whichever gets main passing sooner.

- When the job failed by chance, fix what makes it unreliable. A rerun alone doesn't finish this bug.
- Run the failed jobs' commands yourself before you finish, where your machine can run them.
- When only main can run a failed job, say so in your evidence, with what you checked instead, and
  end with `built`. The next run on main tests the fix.
- When an open pull request already fixes this, or main passes again and you find nothing to fix,
  end with `blocked` and say so.
```

The source files its text in the item's top-level `body`, because boxxy refuses `fields.body` in
every release above 0.10.1. The bug type reads `fields.body` today, so every build item moves first:

```ts
// deployment
const buildInput = z.object({
  // …existing fields
  body: z.string().optional(), // only an item filed before the move holds its text here
});

// what `waitsFor` holds for each item
const filing = z.object({
  // …existing fields
  body: z.string().optional(), // required would narrow triage's live outcome, and fail the put
});
```

## Constraints

Filing:

- One break of one repo has at most one open bug for push runs and one for scheduled runs. A break
  starts at the first failed run after a passing one.
- When a bug ends and the next run still fails, the source files another bug for that run.
- A new break gets its own bug, even while a bug from an earlier break is held.

Following pepys:

- The plug-in stores nothing on disk. When it starts, and each time its connection or the stream
  ends, it drops its rows and reads the feed from the start.
- The plug-in delivers nothing until it has read up to the feed's newest entry, so it never sends a
  failure that a later entry ends. It then delivers each row that is failing.
- After that, the plug-in delivers a failing row each time the row changes, and every failing row
  once an hour. The hourly send covers a run that failed while an earlier bug was still open, and an
  event that boxxy refused.
- When boxxy answers `retry`, the plug-in delivers the row again a minute later, as the row is then.
  It drops the row when it is passing by then.
- The plug-in connects again when pepys sends no bytes for 2 minutes, because pepys sends a
  keep-alive at least once a minute.
- The plug-in logs a lost connection, and logs again every 10 minutes while it can't reach pepys.
- The plug-in delivers the failing rows of every workflow. The source picks Main.

Moving the text of build items:

- In hq, file every build item with a top-level `body`, and nothing in `fields.body`.
- A flow reads the top-level `body`, and reads `fields.body` when the top-level one is empty.
- A flow that files an item from an older `waitsFor` entry moves its `fields.body` to the top level.
- The move runs on boxxy 0.10.1 and on later releases, so it merges before any boxxy upgrade.

Roll it out in this order, each step after the one before:

1. Merge the move of the build items' text.
2. Release boxxy with item sources, and pepys with the feed and the table.
3. Publish the plug-in, built on that boxxy release. The owner publishes its first version by hand.
4. In the owner's cloud repo:
   - name the `github_workflow_status` feed in the pepys deployment;
   - move the server install to that boxxy release, add the plug-in to it, and add the plug-in to
  the
     list of those a deployment may import;
   - give the build agents' GitHub role `actions: read`, while boxxy runs no build, because a change
     of its permissions takes the secret away from each running session.
5. Merge the source, with the plug-in in the deployment's `plugins`.

## Decisions

- **Red main is a source in this deployment.** To change the rule for what to file, merge a change
  here. None of the rule is in boxxy's core.
- **boxxy owns a broken main until it passes.** boxxy merges the fix itself in the repos that its
  merge job may write to, so the fix doesn't wait for the owner.
- **An agent may fix, revert or repair a flaky test.** The agent has the log, so it chooses better
  than a fixed rule.
- **No check holds back a fix that weakens a test.** The owner audits the work afterwards and
  corrects what they find.
- **Failures come from pepys's change feed.** pepys receives GitHub's events already, so no repo
  needs a workflow and nothing polls GitHub.

## Designer's calls and assumptions

- **The feed is a package of its own.** A deployment imports only a plug-in's main entry, and the
  main entry of `@zgeoff/boxxy-pepys` is a pepys plug-in, which boxxy's bundler refuses. The option
  turned down is a second entry in that package, which takes a change to boxxy's CLI.
- **The server install passes its list of repos to the feed.** The same list limits the merge job,
  so boxxy files no bug that it couldn't merge, and no second copy can drift.
- **Build agents can read Actions, and can't start, rerun or cancel a run.** Some workflows hand a
  secret to the code of the branch they run on, and a leaked secret can't be taken back. An agent
  can't run a main-only job before the merge, so the run on main is the test.
- **Assumes GitHub sends pepys `workflow_run` events for every repo.** Check it before you deploy
  the table's consumer, as the design of the pepys table says.

## Accepted risks

- **The first start files a bug for every main that is failing then.** The owner sees them
  all in boxxy. A closed bug never comes back for the same run.
- **A run that started before a fix merged can file a spare bug.** One agent session finds nothing
  to fix and ends `blocked`. The owner sees the held bug and closes it.
- **A held bug blocks another bug for the same break, and stays open after main passes.** One
  example
  is a bug that waits on someone's open pull request. The owner sees it with every other held item,
  and retries or closes it.
- **A held bug can also block the next break's bug, when GitHub's events arrive out of order.**
  pepys
  drops a passing run that arrives after a newer failure, so two breaks look like one. The owner
  sees main failing and a held bug with that title, and closes the bug. The next send files a new
  one.
- **A fix that only main can test may be wrong.** Main stays broken, and the source files a bug for
  the new run. The owner sees each try in boxxy. Nothing limits the number of tries.
- **No bug gets filed while the plug-in can't reach pepys.** The owner sees a red main with no bug,
  as happens for every red main without this work, and finds the reason in the server's log. The
  plug-in files for each main that is still failing once it connects.
- **Three agent sessions run at once, so an urgent bug can wait for one to end.** The owner sees the
  queue in boxxy and can raise the limit.

## Builder decides

- The client that reads the feed, and what its tests read from.
- The names of internal functions and files.

## Out of scope

- A workflow other than `.github/workflows/main.yml`, such as a release check or a repo sync. A repo
  with no such workflow gets no bug.
- Stopping merges while main is broken.
- Closing a bug when main passes again. A source only files.
