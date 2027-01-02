# Flows

The deployment routes each item to a flow by its item type, and the flow puts the
[steps](./steps.md) in order. An `idea` runs triage and files the item it becomes. Each item type
that builds runs rounds of build, review and changed-paths until a merge lands it, or until it needs
the owner, and a `feature` runs the design step first. A pull request gets one full review, and
later reviews only re-check the open findings, except where
[the rounds of a build](#the-rounds-of-a-build) call for a review of what changed since. When the
rounds run out, the flow asks the owner for [a ruling](#the-ruling), and when a build ends
`blocked`, it asks him [what the builder does next](#a-blocked-build).

A `design` or an `investigation` ends with its design and builds nothing. A `rollout` files one item
per repo and reports once they have all ended. A source files an `idea` when a repo's main breaks,
triage files a `bug` only for a real break, and that bug [merges a fix or ends](#the-unresolved-end)
without asking the owner. Most items end silently.

The owner hears of an item only through a report or a hold, and every flow binds both to
`@boxxy/reporter-jsonl`, so each one lands as a line in that reporter's file. He reads the file, and
answers a report with `boxxy item send`. Run the server at boxxy 0.16.0 or later, because an older
server can't read the atc worker's `not-now`.

```mermaid
flowchart LR
  redMain[red-main source] --> idea[idea]
  idea --> triage
  triage -->|"accepted"| buildType["bug, improvement, chore, refactor, perf, hillclimb"]
  triage -->|"accepted"| feature[feature]
  triage -->|"accepted"| designOnly["design, investigation"]
  triage -->|"needs-owner"| question[question report, answer message]
  question --> triage
  feature --> design[design step]
  design -->|"parts"| designedFeature[designed-feature]
  design --> round
  designOnly --> result[end value, read with item get --result]
  rollout[rollout] -->|"one child per repo"| buildType
  rollout -->|"one child per repo"| designedFeature
  rollout --> summary[summary report]
  buildType --> round["round: build, review, changed-paths"]
  designedFeature --> round
  round -->|"owner-held path"| goAhead[goAheadNeeded report, goAhead message]
  round --> merge
  goAhead --> merge
  merge -->|"repair, stale"| round
  round -->|"rounds run out"| ruling[rulingNeeded report, ruling message]
  ruling -->|"changes"| round
  round -->|"red-main bug that would wait for the owner"| unresolved[ends unresolved]
  merge -->|"red-main bug that would wait for the owner"| unresolved
  round -->|"build blocked"| blocked[buildBlocked report, unblock message]
  round -->|"deployed fix for an alert"| waitingForClear[wait for alertCleared]
  waitingForClear --> cleared[ends cleared]
  blocked -->|"alertCleared for an alert bug"| cleared
  blocked -->|"continue"| round
  ruling -->|"merge"| recheck[re-check the head]
  recheck -->|"passes"| merge
  recheck -->|"passes, owner-held path"| goAhead
  recheck -->|"finds something"| ruling
```

Read [Steps](./steps.md) for what each step takes and ends with, and [Plug-ins](./plugins.md) for
the review and changed-paths steps.

## Item types and their fields

An item type owns its items' fields and names the flow they run. `idea` takes the repo, `tell`, the
design mode, `urgent` and `endsUnresolved`, and [the idea flow](#the-idea-flow) hands the last two
to what it files. `rollout` takes the repos, the item type of its children, the change and `urgent`.
Every other item type takes the build flow's input with `urgent` added, the `design` and
`investigation` types included, because triage files them with the same fields. Apart from the idea
flow, only the pools read `urgent`, so add it to each item type's schema and keep it out of the
other flows' inputs.

| Item type                                                                          | Flow                                            | Reports                                                                   |
| ---------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| `idea`                                                                             | `idea`                                          | `question`                                                                |
| `bug`, `improvement`, `chore`, `refactor`, `perf`, `hillclimb`, `designed-feature` | `build-<type>`, on its `build-<type>-v2` recipe | `designWanted`, `goAheadNeeded`, `rulingNeeded`, `buildBlocked`, `landed` |
| `feature`                                                                          | `build-feature`, which designs first            | `designWanted`, `goAheadNeeded`, `rulingNeeded`, `buildBlocked`, `landed` |
| `design`, `investigation`                                                          | `design-only`                                   | `designWanted`                                                            |
| `rollout`                                                                          | `rollout`                                       | `summary`                                                                 |

One function makes every build flow, so the build flows differ only in their build recipe, and in
the design step that a `feature` runs first.

Every filing a flow makes is keyed from the filing item's key, so an evaluation that runs again
files nothing twice. The one exception is the items an item waits for. Triage names each of those by
the key boxxy holds it under, so the filing binds to that item. The deployment declares every item
type that the `triage` step can accept.

A flow files an item's text as the item's `body`, because boxxy refuses a `body` key in an item's
fields. An item filed before that refusal still holds its text in `fields.body`, and the flows read
it from there when the item's own body is empty.

## The idea flow

The flow starts triage with the idea and the repos boxxy manages. Keep that list in
`deployment/src/policy/constants.ts` equal to the server install's repo list, `BOXXY_REPOS` in
zgeoff/cloud, because the deployment can't read the server's settings. When an idea's fix belongs in
a repo outside the list, triage ends `needs-owner` and asks you to take the fix there yourself, with
the diagnosis, the reproduction and any patch. boxxy never builds, pushes or files anything in that
repo.

The flow acts on each outcome of triage this way:

- `accepted` files one item of the type triage set, under `<idea key>/<type>`, with triage's body,
  acceptance lines, design mode and the items it waits for. The item is urgent when triage says so.
  When triage says nothing, the item takes the idea's `urgent`.
- `split` files each part as an `idea`, in the repo the part names, with the idea's `urgent` and
  `endsUnresolved`.
- `duplicate` ends the idea with the key of the item it repeats, and with what the request adds that
  the other item lacks, for you to add to that item. That text is empty when triage gives none.
- `declined` ends the idea with the reason and the pull request that already does the work, or with
  no pull request when the request needs no work and has none.
- `needs-owner` sends a `question` report and waits for an `answer` message. It then runs triage
  again under the next key, with the answer as input, continuing the session that asked.

After `accepted` or `split`, the idea ends at once, whatever the new items do. An idea with
`endsUnresolved` first waits for every item it filed to end. A source sees only the live items that
it filed itself, so the waiting idea is what stops the source from filing the same break again. The
waiting idea runs no agent.

## Who may steer an item

A flow applies an `answer`, an `attendedDesign`, a `goAhead`, a `ruling` or an `unblock` message
only from the callers named `owner` and `lead-agent`, and skips the same message from any other
caller. Keep those two names the same as the names that the server install's middleware gives the
owner and his lead agent. The flow sees only the caller that the middleware named for the call, so
send an attended design session's `attendedDesign` message under one of those two callers. The flow
can't tell that session apart from the owner or his lead agent.

## The rounds of a build

A build flow runs the build, then the review and changed-paths together on the head the build
pushed. A later round continues the earlier build's session, with the findings that sent it back as
input. Review's `changes-requested`, the merge's `repair`, the merge's `stale` and the owner's
`changes` each send a build back. Each cause has its own budget of 3, and the fourth send-back of
one cause [asks the owner for a ruling](#the-ruling). A ruling of `changes` renews the budgets, and
the flow sets no limit on an item's total rounds. A bug from the red-main source keeps these
budgets, and [ends](#the-unresolved-end) at each point where this section asks the owner or holds
the item.

A pull request gets one full review. Once a review of it ends `passed` or `changes-requested`, every
later review of it takes the earlier head and `fixes: true`, so noslop only re-checks the open
findings. A merge repair or a moved head changes nothing about that. In these cases, noslop reviews
again, and reads only the files whose change differs from the last one it reviewed:

- The owner asked for changes, in a `goAhead` or a `ruling`, because that is new work.
- The owner answered a blocked build, because his answer can change what the builder builds.
- A later build answers with another pull request. noslop passes a re-check of a pull request that
  no review covered, so a re-check would let its whole diff merge unread. noslop reviews all of a
  pull request it has never reviewed.

Code written to repair a conflict or a red check after a pass gets CI and no fresh review, so a
break shows in CI or on `main`, where [the red-main source](#the-red-main-source) files it.

The flow merges only a head that the build pushed, review passed and changed-paths listed, so all
three heads go in the merge's `heads`. The merge's `checks` hold only noslop's own check, which
stays red while a finding has no answer, and the merge job adds each check the base branch requires.
The flow never gates on the evidence a builder lists, because a builder can name a check that never
runs. To make a check gate the merge, require it in the repo's ruleset for `main`. The flow holds
the item when the build names a pull request outside the item's repo, when a first review of a round
requests changes on a head the build didn't push, when the merge ends with an outcome other than
`merged`, `repair` or `stale`, or when a step's attempts run out.

Each hold on a step's answer names that step's key, so once you fix the cause, `boxxy run retry`
runs the step again, and the flow carries on from it. A build that names a pull request in another
repo names its build key, a review that didn't pass names its review key, and a merge names its
merge key, such as a merge refused because the repo is off the merge job's list. A design that ends
`blocked` or `abandoned` names `design`.

The merge recipe, `merge-squash-v1`, runs a `stalled` merge again until its attempts run out. While
a required check is pending, the `@boxxy/github` merge job waits for it, up to a minute before the
recipe's timeout. A CI run longer than both attempts' waits holds the item on the merge's key with
`attempts used up`. Once the checks finish, the owner retries that key with `boxxy run retry`, which
runs the merge again.

## A build that runs out of time

boxxy resumes no session after a timeout, so the retry of a build starts in a fresh clone. The flow
gives every build of an item the recipe's time limit and the same branch, named from the item's key.
The builder pushes to that branch as it works, and a retry looks for the branch and its open pull
request before it starts, then carries on from them.

## The unresolved end

The red-main source files its ideas with `endsUnresolved: true`, no other source does, and the idea
flow hands it to each item it files. A bug with it merges a fix or ends, because a bug that waits
would stop the source from filing another idea for the same break. The flow ends it `unresolved` at
every point where another item would hold, or would send a report that asks the owner something. A
change that needs [the go-ahead](#the-go-ahead) ends the bug, so nothing the owner would have to
approve merges without him. When a step's host is down or its account is at a usage limit, boxxy
runs the step again until it can run, and the bug stays open.

The flow leaves the pull request open and applies no message. `boxxy item get <item> --result`
returns why the bug ended, with the last pull request a build named and the findings still open on
it.

The break's idea ends `unresolved` too, when triage uses up its attempts or its run is cancelled.
Its result holds the cause.

boxxy itself can still hold the bug or the idea, such as when it can't evaluate the flow or when the
server has no plug-in for a step's worker. A held idea, or a held bug under it, blocks another idea
for its break until someone closes it or fixes the cause.

## The feature's design

A `feature` runs the design step on `design-v3` before its first build, unless its design mode is
`attended`. The flow holds the item when the design ends `blocked` or `abandoned`. Otherwise the
build reads the design's text, or its location when it has one, and the design's acceptance lines in
place of the item's.

The flow files each part of the design as a `designed-feature` item, keyed
`<feature key>/part/<part key>`, with the part's body, which holds its share of the design, and the
part's acceptance lines. Each part waits on the parts its links name, and on the feature when a link
names `item`. The feature waits for each part that blocks it before its first build. The flow files
none of an agent design's follow-ups. They stay in the design step's result, where the owner reads
them and asks for any he wants.

One design can split across the managed repos. Each part names its repo as `owner/name`, or names
none for the feature's repo. The design step refuses a repo that boxxy doesn't manage, and compares
repo names without case.

When an item of any build type has the design mode `attended`, the flow skips the design step and
sends `designWanted` under the key `design-session`. The report holds the design session's prompt,
already filled in for the item, so whoever starts the session needs to know nothing about designs.
[Stu](https://github.com/zgeoff/skills/blob/main/skills/stu/SKILL.md), the owner's conversation with
his agents, starts that session outside boxxy, at most one at a time, and the owner joins it. The
flow then waits for an `attendedDesign` message, which holds an `outcome`:

- `designed` carries the design step's own result: text, location, acceptance, risks, parts,
  follow-ups and friction. The flow files the parts as it does for an agent's design, so a builder
  can't tell who made the design. It also files each follow-up as an `idea`, in the repo the
  follow-up names, or in the item's repo when it names none, because the owner approved each one in
  the session. The build reads the design's location, or its text, and its acceptance lines.
- `dropped` carries the owner's reason. The item ends `dropped` with that reason, and is not held.

Each flow's `receives` keeps the `designed` message, which carries only a location and acceptance
lines, because a live item may wait on it. No flow reads it, and an item that gets one keeps waiting
for `attendedDesign`.

## The go-ahead

A build's change needs the owner's go-ahead before the merge when it changes an owner-held path, or
when GitHub cut the list of changed paths short. A path is owner-held when its file is named
`README.md`, `AGENTS.md`, `CLAUDE.md` or `SKILL.md` in any folder, or when it sits under a skill's
`references` folder. The names match in that exact case, so `readme.md` is not owner-held. The owner
holds the skill and agent-instruction files because they steer the agents, and each README because
it is a package's public front door. When a red-main bug's change needs the go-ahead, the bug
[ends](#the-unresolved-end) with its pull request open.

The verify skill is the one exception, because a feature's build updates its maps. Its top-level
`SKILL.md` and the files under its `references` folder are not owner-held, except for a file named
`README.md`, `AGENTS.md` or `CLAUDE.md`, which is owner-held wherever it sits. A `SKILL.md` deeper
in the verify folder stays owner-held. The check reads only the outermost skill's `references`
folder in a path, so a verify folder nested inside another skill's `references` folder stays
owner-held. [`is-owner-held.ts`](../../deployment/src/policy/is-owner-held.ts) holds the check.

Some files of zgeoff/cloud are owner-held too, because cloud deploys what merges. They are the
tailnet policy's folder, the public keys that sign in to the hosts as root, the list of open ports,
the `disko.nix` disk layouts of the OVH and home servers, the files that unlock the encrypted
datasets, the cluster disk's size and the files that grow it, and the helpers that create a
namespace and the cluster provider. A change to a host's `configuration.nix` needs no go-ahead, even
when it opens a port on the home network. Disk scripts that a person runs by hand in a reinstall
need none either, because a merge never runs them. The file of zgeoff/vers that declares the live
game's database is owner-held as well, because it protects the database from deletion. The check
reads a path without its repo, so a file at the same path in another repo needs the go-ahead as
well.

The flow sends `goAheadNeeded` with the pull request, the head and the changed owner-held paths, and
waits for a `goAhead` message. The list of paths is empty when no listed path is owner-held and the
go-ahead is needed only because GitHub cut the list short. The flow applies a `goAhead` only from
the owner or his lead agent, as [who may steer an item](#who-may-steer-an-item) says, and only for
the same pull request and head, so an agent that built a change can't give it a go-ahead. The answer
is kept by pull request and head, so a later round on the same head reuses it. A ruling sets aside a
kept `changes`, and the flow asks again about that head. A later head needs its own go-ahead.

## The ruling

When a cause has used its budget, the flow sends `rulingNeeded` with the pull request, the head, the
cause and the findings still open, and waits for a `ruling` message. A bug from the red-main source
[ends](#the-unresolved-end) instead. The flow applies a `ruling` under the same rules as a
`goAhead`: the same two callers, the same pull request and the same head. Each ask takes a new
message. A `ruling` takes one of three decisions:

- `stop` ends the item `stopped`.
- `changes` sends its findings to the builder, and gives every cause a fresh budget.
- `merge` runs the re-check of the open findings again. The owner first accepts the finding in its
  thread on the pull request as a repo admin, so noslop's check can pass, and then sends the ruling.
  When the re-check passes, the flow carries on to the go-ahead and the merge. When it finds
  something, the flow asks again with the new findings. When it read another head, the flow asks
  again with the earlier findings and names that head. A re-check whose attempts run out holds the
  item on its key, and `boxxy run retry` runs it again with the ruling still standing. The merge
  still requires noslop's check.

## A blocked build

When a build ends `blocked`, the flow sends `buildBlocked` with the build's key, the cause and the
builder's reason, and waits for an `unblock` message. A bug from the red-main source
[ends](#the-unresolved-end) instead. The flow applies an `unblock` only from the same two callers,
and only when it names that build. An `unblock` takes one of two decisions:

- `continue` starts the next build in the blocked build's session, or in a fresh one when that
  session is gone. The builder gets the findings it had before, the reason the last build gave, then
  the owner's findings.
- `stop` ends the item `stopped`.

A bug from [the alert-firing source](#the-alert-firing-source) also takes an `alertCleared` message
while it waits, from the alert feed's caller `service:alert-feed` or a steering sender. The item
then ends `cleared`. When both messages are there, the `unblock` wins. When the builder verifies the
deployment of an existing fix and nobody needs to act, it returns `blocked` with the cause
`waiting-for-alert-clear`. The flow waits only for `alertCleared` and sends no report.

## The open items of a build

A build's open items are work in another repo that its item needs. The flow files each one there as
an `idea`, once for its repo and title, and waits for none of them. It never files an open item that
names no repo or the item's own repo, because the builder does that work in its own pull request.
Such an open item stays in the build's result.

## A request that was wrong

When the request got something wrong and the work changed because of it, the builder says so in
`changedFromRequest`: what was wrong, and what it built instead. The item then ends `merged` with
the note from its last build in its value, which `boxxy item get <item> --result` returns. With no
note, the item ends `merged` with no value.

## The design-only flow

A `design` item runs the design step on `plan-v3`, and an `investigation` item on
`investigation-v3`. When the step ends `designed`, the flow files none of the design's parts or
follow-ups, and ends `designed` with the design's text, location, parts and follow-ups. The owner's
lead agent hears of the end from `boxxy item watch --ended`, reads the value with
`boxxy item get <item> --result`, and files the parts and follow-ups the owner picks. The flow holds
the item when the design ends `blocked` or `abandoned`.

For an attended design, the flow sends `designWanted` under `design-session` with the plan prompt
filled in, as a build flow does, and waits for `attendedDesign`. When the outcome is `dropped`, the
item ends `dropped` with the reason. When it is `designed`, the owner has approved each part and
follow-up in the session, so the flow files them. It files each part as a `designed-feature` item in
its own repo, keyed `<item key>/part/<part key>`, waiting on the parts its links name, and each
follow-up as an `idea`. An item that only designs has no build to block, so boxxy refuses an
`attendedDesign` message with a part that links `item`, and says why. The flow then ends `designed`
with the text, location, parts and follow-ups.

## The rollout flow

A `rollout` names the repos, the item type its children take as `childType`, and the change: a
title, a body and acceptance lines. A child takes any type that builds, other than `feature`,
because a feature designs first and files parts, so it doesn't fit a rollout. File a rollout that
needs a design as a `design` item, and file its parts afterwards. The flow files one child per repo,
keyed `<rollout key>/<repo>`, with the field `rollout` set to its own key, and waits for every child
to end. Each build of a child gets a note that names the rollout, so the builder knows to set
`unusual`. A child whose builder names something `unusual` ends `flagged` before review, with its
pull request open and unmerged. Once every child has ended, the flow sends one `summary` with the
repos that merged, each flagged repo with its pull request and note, and each other end with its
reason, then ends `reported`. A child closed by hand as `flagged`, with no pull request and note,
counts among the other ends. A repo named twice gets one child, and appears once in the summary. A
child that holds keeps the rollout waiting, and its own hold reaches the owner.

## The red-main source

The `red-main` source files an urgent `idea` when a repo's `main.yml` or `host.yml` workflow fails
on its default branch. Triage looks at the break first, and files a `bug` only for a real one. The
bug flow then builds, reviews and merges the fix. The source fires on the event `workflow-failing`
of [the pepys feed](./plugins.md#the-pepys-feed), which delivers the failing rows of every workflow,
and it files only for those two. It watches `host.yml` because zgeoff/cloud checks and switches its
servers there. pepys's change feed supplies the failures, so no repo needs a workflow that reports
its failures, and nothing polls GitHub. A change to the rule for what to file is a merge here.

A break starts at the first failed run after a passing one. Each workflow of a repo has breaks of
its own, and a push break and a scheduled break are two breaks. The source files one idea for each
break, keyed `red-main/<repo>/<workflow>/<event>/<failingSince>/<run ID>/<run attempt>`, and files
nothing for a later failure of that break while that idea is open. The idea stays open until the bug
it files ends. When the idea ends while main still fails, the source files another for the break's
latest failed run, unless the ended idea was for that run. A new break gets its own idea, even while
an idea of an earlier break is open.

The idea's body links the failed run and the commits since the last passing one, and holds the
instructions that only a broken main needs, one section for triage and one for the builder. The
triage prompt holds none of them. Triage only looks. It ends the break's idea in one of these ways:

- `declined`, when the failed jobs have passed in a newer run, or when a merged pull request or a
  person's open one already fixes the break. It names that pull request when there is one.
- `duplicate`, when the break repeats another item.
- `split` with one part, when the cause is in another managed repo.
- `needs-owner`, when no code change can fix the break, such as an expired credential or a provider
  outage.
- `accepted` as a `bug` otherwise, and also when the build agents have an open pull request that
  fixes the break, so the builder takes that one over.

Triage also says whether the bug is urgent: it is when the break blocks deploys or merges, and it is
not for a failure such as one flaky test. A split part carries the same rule, so the triage in the
other repo decides it too. The builder's section tells the agent to get main passing again by fixing
the cause or reverting the commit, whichever is sooner. It does not tell the agent to rerun a flaky
job and stop. When the build agents have an open pull request that fixes the break, the section
tells the agent to take it over and open no other, so a later bug can land an earlier bug's work.

Keep these choices:

- A bug merges a fix or [ends](#the-unresolved-end), and never checks whether main recovered. When
  main still fails, the source files a new idea for a later failed run. boxxy merges the fix itself
  in the repos that its merge job may write to. The server install passes that same list of repos to
  the feed, so the source files nothing for a repo that boxxy can't merge in.
- The agent chooses between a fix, a revert and a repair of a flaky test. No check holds back a fix
  that weakens a test. The owner audits the work afterwards.
- The GitHub roles of triage and of the build agents can't start, rerun or cancel a run, because
  some workflows hand a secret to the code of the branch they run on. An agent can't run a job that
  only main runs before the merge, so the run on main is the test.

Only `main.yml` and `host.yml` count. A repo with neither gets no idea, and no other workflow, such
as a release check or a repo sync, files one. The source never closes an item when main passes
again, and nothing stops a merge while main is broken.

The accepted risks, each with how the owner notices:

- The first delivery files an idea for every main that is failing then. Each hourly resend files one
  only for a failing main that has no open idea for its break and no earlier idea for that run. The
  owner sees them all in boxxy, and a closed idea never comes back for the same run.
- A real break costs one short triage session before its fix starts. The owner sees it in boxxy.
- A fix in another repo is triaged twice, once in each repo. The owner sees the cost in boxxy.
- While main stays red with a person's open fix, each new failed run can cost one more triage
  session. The same holds while triage ends a break as a duplicate of an open item. The owner sees
  the sessions in boxxy.
- Triage can decline a real break by mistake. The next failed run files a new idea, and main stays
  red until then. The owner sees the red main on GitHub.
- A question to the owner can outlive the break it asks about. He sees the question and closes the
  item. A later break has a new key, so the old question doesn't block it.
- A red-main idea stays open while its bug builds, so the queue shows both. The owner sees both in
  boxxy.
- A run that started before a fix merged can file a spare idea. One triage session declines it. The
  owner sees its cost in boxxy.
- During a long outage, a break can get one idea after another, and one bug after another, each with
  its own builds, with no cap. The owner sees them and their cost in boxxy.
- When a bug ends without a fix and no later run has failed, main stays red with no open bug until
  the next push or scheduled run. The owner sees the red main on GitHub.
- A pull request can stay open after its bug ends. The owner sees it on GitHub, and a later bug can
  take it over. When the pull request needs the go-ahead, each bug that takes it over ends there,
  until the owner merges it himself.
- GitHub refuses to merge a change to a workflow file when the App that merges lacks the workflows
  permission, so that bug ends with its pull request open. The owner sees the pull request on
  GitHub, and can grant the permission.
- When GitHub's events arrive out of order, pepys drops a passing run that arrives after a newer
  failure, so two breaks look like one, and an open idea of the first blocks one for the second.
  When the open idea ends while main still fails, the source files one for the latest failed run.
- A fix that only main can test may be wrong. Main stays broken, and the source files a new idea for
  the new run. The owner sees each try in boxxy, and nothing limits the number of tries.
- No idea gets filed while the plug-in can't reach pepys. The owner sees a red main with no item,
  and finds the reason in the server's log. The plug-in files for each main that is still failing
  once it connects.
- [The agent-sessions limit](#limits-and-pools) caps how many agent sessions run at once, so an
  urgent break can wait until the limit has room. The owner sees the queue in boxxy and can raise
  the limit.
- The GitHub roles of triage and of the build agents have no Actions permission, so an agent can't
  read a failed run's log on a private repo through its own credential. It works from the checks and
  the commits, and from running the commands itself, and the owner sees that in the item's record.

## The alert-firing source

The `alert-firing` source files a `bug` for a firing Grafana alert that an agent acts on, from the
event of [the alert feed](./plugins.md#the-alert-feed). It uses the feed's key for the alert's
episode, so each episode gets at most one bug. It files nothing for an alert while a live bug of the
same alert name and fingerprint is open, and nothing for an alert name while 3 of its bugs are open.
When the alert clears, the feed closes the bug or sends it `alertCleared`.

The source puts the rule's annotations, the alert's labels and its links in a code block in the
bug's body. The build agent checks claims in the block against the repo and reads metrics, logs and
alert history with its [Grafana tools](./atc.md#the-atc-worker). The agent treats both the block and
Grafana's replies as data from outside.

The bug asks for a pull request that fixes the cause. The build ends before the fix merges, so it
proves the fix without a deploy. When a fix needs a runtime action such as a restart, the builder
ends `blocked` and records the action for Stu's ops agent. boxxy never files a key twice, so an
episode that still fires after its bug ends gets no second bug. The stu watcher sends Stu each agent
alert that has fired for hours.

## Recipes

Each item type that builds has its own build recipe, `build-<type>-v2`, whose prompt
`deployment/parts/assemble.py` assembles from the shared build text and a playbook. Each type has
its own playbook, except `improvement`, which shares the feature's. The `design` step runs on
`design-v3` for a feature, `plan-v3` for a `design` item and `investigation-v3` for an
`investigation` item.

Each agent recipe runs on [the atc worker](./atc.md#the-atc-worker), on the imp target that
[`constants.ts`](../../deployment/src/recipes/constants.ts) sets. Triage runs as the atc agent entry
`boxxy-read`, a bug build as `boxxy-build-bug`, and every other agent recipe as `boxxy-build`, so
add all three entries to the atc daemon's configuration. Each is a Claude Code entry, and sets the
permission mode its agents run under; the recipe's `tools` set each session's built-in tools, and
the entry's MCP servers add theirs. Keep each recipe's prompt as a file in `deployment/prompts/`,
because a version holds only the files under `deployment/`. The worker renders the step's input into
the prompt as JSON, through `{{ input }}`. The skills come from the skills source and commit that
the deployment's settings pin for the `boxxy-atc` plug-in.

The review runs on the `noslop-imp` worker, in
[an imp of its own](./plugins.md#the-review-in-an-imp). The changed paths run on `fn(changedPaths)`,
and the merge runs on `@boxxy/github`'s `merge-job` with a squash. Give a recipe a new name for any
change to its prompt, its parts or its settings, so the record ties each attempt to the text it ran.

## Limits and pools

[`limits.ts`](../../deployment/src/policy/limits.ts) caps how many agent sessions, reviews and
merges run at once. A merge runs no agent, so merges get their own, higher limit. Each step has one
pool, which takes urgent items first, then the oldest item, then the run that was wanted first.
