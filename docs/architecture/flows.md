# Flows

The deployment routes each item to a flow by its item type, and the flow puts the
[steps](./steps.md) in order. An `idea` runs triage and files the item it becomes. Each item type
that builds runs rounds of build, review and changed-paths until a merge lands it, or until it needs
the owner, and a `feature` runs the design step first. A `design` or an `investigation` ends with
its design and builds nothing. A `rollout` files one item per repo and reports once they have all
ended. Most items end silently.

The owner hears of an item only through a report or a hold, and every flow binds both to
`@boxxy/reporter-jsonl`, so each one lands as a line in that reporter's file. He reads the file, and
answers a report with `boxxy item send`. Run the server at boxxy 0.9.5 or later: an older server
starts no item and sends no report.

```mermaid
flowchart LR
  idea[idea] --> triage
  triage -->|"accepted"| buildType["bug, improvement, chore, refactor, perf, hillclimb"]
  triage -->|"accepted"| feature[feature]
  triage -->|"accepted"| designOnly["design, investigation"]
  triage -->|"needs-owner"| question[question report, answer message]
  question --> triage
  feature --> design[design step]
  design -->|"parts"| designedFeature[designed-feature]
  design --> round
  designOnly --> followUps[followUps report]
  rollout[rollout] -->|"one child per repo"| buildType
  rollout -->|"one child per repo"| designedFeature
  rollout --> summary[summary report]
  buildType --> round["round: build, review, changed-paths"]
  designedFeature --> round
  round -->|"owner-held path"| goAhead[goAheadNeeded report, goAhead message]
  round --> merge
  goAhead --> merge
  merge -->|"repair, stale"| round
```

Read [Steps](./steps.md) for what each step takes and ends with, and [Plug-ins](./plugins.md) for
the review and changed-paths steps.

## Item types and their fields

An item type owns its items' fields and names the flow they run. `idea` takes the repo, `tell`, the
design mode and `urgent`. `rollout` takes the repos, the item type of its children, the change and
`urgent`. Every other item type takes the build flow's input with `urgent` added, the `design` and
`investigation` types included, because triage files them with the same fields. Only the pools read
`urgent`, so add it to each item type's schema and keep it out of every flow's input.

| Item type                                                                          | Flow                                            | Reports                                   |
| ---------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| `idea`                                                                             | `idea`                                          | `question`                                |
| `bug`, `improvement`, `chore`, `refactor`, `perf`, `hillclimb`, `designed-feature` | `build-<type>`, on its `build-<type>-v2` recipe | `designWanted`, `goAheadNeeded`, `landed` |
| `feature`                                                                          | `build-feature`, which designs first            | `designWanted`, `goAheadNeeded`, `landed` |
| `design`, `investigation`                                                          | `design-only`                                   | `designWanted`, `followUps`               |
| `rollout`                                                                          | `rollout`                                       | `summary`                                 |

One function makes every build flow, so the build flows differ only in their build recipe, and in
the design step that a `feature` runs first.

Every filing a flow makes is keyed from the filing item's key, so an evaluation that runs again
files nothing twice. The one exception is the items an item waits for. Triage names each of those by
the key boxxy holds it under, so the filing binds to that item. The deployment declares every item
type that the `triage` step can accept.

A flow files an item's text as the item's `body`, never in its fields, because boxxy refuses a
`body` key there. An item filed before that refusal still holds its text in `fields.body`, and the
flows read it from there when the item's own body is empty.

## The idea flow

The flow acts on each outcome of triage this way:

- `accepted` files one item of the type triage set, under `<idea key>/<type>`, with triage's body,
  acceptance lines, design mode and the items it waits for, and the idea ends.
- `split` files each part as an `idea`, in the repo the part names, and the idea ends.
- `duplicate` ends the idea with the key of the item it repeats, and with what the request adds that
  the other item lacks, for you to add to that item. That text is empty when triage gives none.
- `declined` ends the idea with the reason and the pull request that already does the work.
- `needs-owner` sends a `question` report and waits for an `answer` message. It then runs triage
  again under the next key, with the answer as input, continuing the session that asked.

## Who may steer an item

A flow applies an `answer`, a `designed` or a `goAhead` message only from the callers named `owner`
and `lead-agent`, and skips the same message from any other caller. Keep those two names the same as
the names that the server install's middleware gives the owner and his lead agent. The flow sees
only the caller that the middleware named for the call, so send an attended design session's
`designed` message under one of those two callers. The flow can't tell that session apart from the
owner or his lead agent.

## The rounds of a build

A build flow runs the build, then the review and changed-paths together on the head the build
pushed. A later round continues the earlier build's session, with the findings that sent it back as
input. Review's `changes-requested`, the merge's `repair`, the merge's `stale` and the owner's
`changes` each send a build back. Each cause has its own budget of 3, and the fourth send-back of
one cause holds the item with `rounds used up`.

When the last send-back came from review, the next review judges the fixes: it takes the earlier
head and `fixes: true`. Every other send-back gets a full review.

The flow merges only a head that the build pushed, review passed and changed-paths listed, so all
three heads go in the merge's `heads`. The merge's `checks` hold only noslop's own check, which
stays red while a finding has no answer, and the merge job adds each check the base branch requires.
The flow never gates on the evidence a builder lists, because a builder can name a check that never
runs. To make a check gate the merge, require it in the repo's ruleset for `main`. The flow holds
the item when the build ends `blocked` or names a pull request outside the item's repo, when a
review requests changes on a head the build didn't push, when the merge ends with an outcome other
than `merged`, `repair` or `stale`, or when a step's attempts run out.

Each hold on a step's answer names that step's key, so once you fix the cause, `boxxy run retry`
runs the step again, and the flow carries on from it. A build that ends `blocked` or names a pull
request in another repo names its build key, a review that didn't pass names its review key, and a
merge names its merge key, such as a merge refused because the repo is off the merge job's list. A
design that ends `blocked` or `abandoned` names `design`.

The merge recipe, `merge-squash-v1`, runs a `stalled` merge again until its attempts run out. While
a required check is pending, the `@boxxy/github` merge job waits for it, up to a minute before the
recipe's timeout. A CI run longer than both attempts' waits holds the item on the merge's key with
`attempts used up`. Once the checks finish, the owner retries that key with `boxxy run retry`, which
runs the merge again.

## The feature's design

A `feature` runs the design step on `design-v2` before its first build, unless its design mode is
`attended`. The flow holds the item when the design ends `blocked` or `abandoned`. Otherwise the
build reads the design's text, or its location when it has one, and the design's acceptance lines in
place of the item's.

The flow files each part of the design as a `designed-feature` item, keyed
`<feature key>/part/<part key>`, with the part's body, which holds its share of the design, and the
part's acceptance lines. Each part waits on the parts its links name, and on the feature when a link
names `item`. The feature waits for each part that blocks it before its first build. The flow files
each of the design's follow-ups as an `idea`, in the repo the follow-up names, or in the feature's
repo when it names none.

When an item of any build type has the design mode `attended`, the flow skips the design step. It
sends `designWanted` and waits for a `designed` message, and the build reads the message's location
and acceptance lines. The attended session files the design's parts itself.

## The go-ahead

A build's change needs the owner's go-ahead before the merge when it changes an owner-held path, or
when GitHub cut the list of changed paths short. A path is owner-held when its file is named
`README.md`, `AGENTS.md`, `CLAUDE.md` or `SKILL.md` in any folder, or when it sits under a skill's
`references` folder. The names match in that exact case, so `readme.md` is not owner-held. The owner
holds the skill and agent-instruction files because they steer the agents, and each README because
it is a package's public front door.

The verify skill is the one exception, because a feature's build updates its maps. Its top-level
`SKILL.md` and the files under its `references` folder are not owner-held, except for a file named
`README.md`, `AGENTS.md` or `CLAUDE.md`, which is owner-held wherever it sits. A `SKILL.md` deeper
in the verify folder stays owner-held. The check reads only the outermost skill's `references`
folder in a path, so a verify folder nested inside another skill's `references` folder stays
owner-held. [`is-owner-held.ts`](../../deployment/src/policy/is-owner-held.ts) holds the check.

The flow sends `goAheadNeeded` with the pull request, the head and the changed owner-held paths, and
waits for a `goAhead` message. The list of paths is empty when no listed path is owner-held and the
go-ahead is needed only because GitHub cut the list short. The flow applies a `goAhead` only from
the owner or his lead agent, as [who may steer an item](#who-may-steer-an-item) says, and only for
the same pull request and head, so an agent that built a change can't give it a go-ahead. The answer
is kept by pull request and head, so a later round on the same head reuses it. A later head needs
its own go-ahead.

## The design-only flow

A `design` item runs the design step on `plan-v2`, and an `investigation` item on
`investigation-v2`. When the step ends `designed`, the flow sends `followUps` with the design's
location, its parts and its follow-ups, files none of them, and ends `designed` with the design's
text and the same suggestions. The owner picks which to file. The flow holds the item when the
design ends `blocked` or `abandoned`. For an attended design, the flow sends `designWanted`, waits
for `designed`, then sends `followUps` with the message's location, and ends `designed` with the
message.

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

## Recipes

Each item type that builds has its own build recipe, `build-<type>-v2`, whose prompt
`deployment/parts/assemble.py` assembles from the shared build text and a playbook. Each type has
its own playbook, except `improvement`, which shares the feature's. The `design` step runs on
`design-v2` for a feature, `plan-v2` for a `design` item and `investigation-v2` for an
`investigation` item.

Each agent recipe runs on [the atc worker](./atc.md#the-atc-worker), on the imp target `geoffcloud`.
Triage runs as the atc agent entry `boxxy-read`, and every other agent recipe as `boxxy-build`, so
add both entries to the atc daemon's configuration. Each is a Claude Code entry, and sets the
permission mode its agents run under; the recipe's `tools` set each session's tool inventory. Keep
each recipe's prompt as a file in `deployment/prompts/`, because a version holds only the files
under `deployment/`. The worker renders the step's input into the prompt as JSON, through
`{{ input }}`. The skills come from the skills source and commit that the deployment's settings pin
for the `boxxy-atc` plug-in.

The review runs on `proc(noslopReview)`, the changed paths on `fn(changedPaths)`, and the merge on
`@boxxy/github`'s `merge-job` with a squash. Give a recipe a new name for any change to its prompt,
its parts or its settings, so the record ties each attempt to the text it ran.

## Limits and pools

At most 3 agent sessions, 4 reviews and 20 merges run at once. A merge runs no agent, so merges get
their own, higher limit. Each step has one pool, which takes urgent items first, then the oldest
item, then the run that was wanted first.
