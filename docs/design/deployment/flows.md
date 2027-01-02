# Flows, item types and policy

Read this before you build a flow, an item type or the policy; build it in the
[build order](./README.md#build-order). The flows put the [steps](./steps.md) in order: triage, an optional
design, then rounds of build, review and merge until the work lands or needs the owner. The item
types route each item to a flow, each flow binds its own recipes and reporters, and the policy sets the limits, the pools and
the schedules. Most items end silently: the owner hears of one only through a report this doc lists,
or a hold.

## Shape

```mermaid
flowchart LR
  idea[idea flow] -->|"files an item of the type triage set"| build[build flow]
  idea --> designOnly[design-only flow]
  build --> round["round: build, review, changed-paths"]
  round -->|"owner-held path"| goAhead[go-ahead report, await message]
  round --> merge
  goAhead --> merge
  round -->|"rounds run out"| ruling[ruling report, await message]
  ruling -->|"changes"| round
  ruling -->|"merge"| recheck[re-check the head]
  recheck -->|"passes"| merge
  recheck -->|"passes, owner-held path"| goAhead
  recheck -->|"finds something"| ruling
  rollout[rollout flow] -->|"files one item per repo"| build
```

## Contracts

### The item types

- `idea` runs the `idea` flow, and reports `question` when triage needs the owner.
- `bug`, `improvement`, `chore`, `refactor`, `perf`, `hillclimb` and `designed-feature` each run
  their own build flow, `build-<type>`, and report `designWanted`, `goAheadNeeded`, `rulingNeeded`, `buildBlocked` and `landed`.
- `feature` runs `build-feature`, which designs first, and reports the same.
- `design` and `investigation` run the `design-only` flow, and report `designWanted`. The lead
  agent reads the finished design from the item's result, as
  [the design-only flow](../../architecture/flows.md#the-design-only-flow) says.
- `rollout` runs the `rollout` flow, and reports `summary`.
- `audit` runs the `audit` flow, and reports `followUps`.

Every flow also binds boxxy's `item.held` fact to the lead agent, so each hold reaches the owner.
Bind each report and that fact to [the atc reporter](../../architecture/atc.md#the-atc-reporter),
whose settings name the lead agent's session. The deployment's flows bind
`@boxxy/reporter-jsonl` until step 3 of the [build order](./README.md#build-order) moves them.

Each item type owns its items' fields and routes each item to its flow. Each item type that runs the
build flow gets its own build flow, because each has its own build recipe; one function makes them
all, so they differ only in that recipe and in the design step that a `feature` runs first. A build
flow's `input` names only the fields it reads, so `urgent`, which no build flow reads, stays out of
it.

```ts
// deployment/src/flows/make-build-flow.ts
const toLead = { via: atcMessage, settings: { session: 'lead' } };

// one build flow per item type, named `build-<type>`, with that type's build recipe
export function makeBuildFlow(type: string, buildRecipe: Recipe<typeof build, AnyWorker>) {
  return defineFlow({
    name: `build-${type}`,
    input: buildInput, // repo, tell, designMode, body, acceptance, waitsFor, rollout
    steps: { design, build, review, changedPaths, merge },
    recipes: {
      design: designV3,
      build: buildRecipe,
      review: reviewNoslopV2,
      changedPaths: changedPathsV1,
      merge: mergeSquashV1,
    },
    reports: { designWanted, goAheadNeeded, rulingNeeded, buildBlocked, landed },
    receives: { attendedDesign, designed, goAhead, ruling, unblock },
    reporters: {
      designWanted: toLead,
      goAheadNeeded: toLead,
      rulingNeeded: toLead,
      buildBlocked: toLead,
      landed: toLead,
    },
    facts: { 'item.held': [toLead] },
    run: runBuild, // the rounds of a build
  });
}

export const buildBugFlow = makeBuildFlow('bug', buildBugV2);

// deployment/src/item-types/bug.ts
const buildFields = buildInput.extend({ urgent: z.boolean().default(false) });

export const bug = defineItemType({ name: 'bug', schema: buildFields, flow: buildBugFlow });
```

### The idea flow

The idea flow is built. Read [the idea flow](../../architecture/flows.md#the-idea-flow).

### The build flow

The build flow is built. Read [the rounds of a build](../../architecture/flows.md#the-rounds-of-a-build)
and [the feature's design](../../architecture/flows.md#the-features-design).

### The design-only flow

The design-only flow is built. Read [the design-only flow](../../architecture/flows.md#the-design-only-flow).

### The rollout flow

The rollout flow is built. Read [the rollout flow](../../architecture/flows.md#the-rollout-flow).

A rollout's children take `bug`, `designed-feature`, `improvement`, `chore`, `refactor`, `perf` or
`hillclimb`. A `feature` designs first and files parts, so it doesn't fit a rollout. File a rollout
that needs a design as a `design` item, and file its parts afterwards.

### The audit flow and the schedules

The audit flow and its schedule land after the first build, as
[the build order](./README.md#build-order) says.

```ts
// deployment/src/policy/schedules.ts
const audits = ['architecture', 'ci', 'cost', 'delivery', 'docs', 'mistakes', 'verification'];

export const weeklyAudits = defineSource({
  name: 'weekly-audits',
  on: schedule('0 6 * * 1', { timezone: 'UTC' }),
  file: ({ at }) =>
    audits.map((name) => ({
      key: `audit/${name}/${at.slice(0, 10)}`,
      type: 'audit',
      title: `Weekly ${name} audit`,
      fields: { skill: `audit-${name}` },
    })),
});
```

The `audit` flow runs one `audit` step, sends `followUps` with the report's location, its summary
and its suggestions, and ends `reported`. The cost and delivery audits read the record through
pepys. An audit of how the factory runs is an ordinary item, measured like the rest.

### Reports and messages

The reports:

- **`question`**, when triage ends `needs-owner`: the question, and the message that answers it.
- **`designWanted`**, when an item needs an attended design: the title, the repo, the body, the
  acceptance lines, and the message that answers it.
- **`goAheadNeeded`**, when a head changed an owner-held path, or GitHub cut its list of changed
  paths short: the pull request, the head and the changed owner-held paths. The paths are empty
  when the go-ahead is needed only because GitHub cut the list short.
- **`landed`**, when an item filed with `tell: true` merged: the pull request and the merge commit.
- **`rulingNeeded`**, when the rounds of a build run out: the pull request, the head, the cause and
  the findings still open.
- **`buildBlocked`**, when a build ends `blocked` and the flow asks the owner what the builder does
  next: the build's key, the cause and the reason. Read
  [a blocked build](../../architecture/flows.md#a-blocked-build) for the blocked builds that send
  none.
- **`followUps`**, when an audit ends: the location and each suggested item.
- **`summary`**, when a rollout's children have all ended: what merged, what was flagged and why,
  and every other end.

The messages:

- **`answer`**, from the owner or his lead agent, the answer to triage's question.
- **`attendedDesign`**, from the owner or his lead agent: the design step's own result, or
  `dropped` with the owner's reason. An attended design session sends it under one of those callers,
  and the flow files the design's parts and follow-ups.
- **`designed`** holds a design's location and acceptance lines. No flow reads it. Keep it in each
  flow's `receives`, because a live item may wait on it.
- **`goAhead`**, from the owner or his lead agent, which sends one only on his word: the pull
  request as `{ repo, number }`, the head, and `merge`, `changes` with findings, or `stop`.
- **`ruling`**, the answer to `rulingNeeded`, from the same senders and with the same parts as
  `goAhead`. Read [the ruling](../../architecture/flows.md#the-ruling) for what each decision does.
- **`unblock`**, the answer to `buildBlocked`, from the same senders: the build's key, and `continue`
  with findings or `stop`. Read [a blocked build](../../architecture/flows.md#a-blocked-build).

### The owner-held paths

The owner-held paths are built. Read [the go-ahead](../../architecture/flows.md#the-go-ahead).

### Limits and pools

```ts
// deployment/src/policy/limits.ts
export const limits = [
  defineLimit({ name: 'agent-sessions', max: 3, counts: { worker: atcSession } }),
  defineLimit({ name: 'reviews', max: 4, counts: { step: review } }),
  defineLimit({ name: 'merges', max: 20, counts: { step: merge } }), // a merge waiting on CI holds no session
];

// urgent work first, then the oldest item, then the run wanted first
export const pools = [triage, design, build, review, changedPaths, merge, audit].map((step) =>
  definePool({
    name: step.name,
    takes: { step },
    order: (run) => [run.item.urgent ? 0 : 1, run.filedAt, run.wantedAt],
  }),
);
```

- Every item type's schema has `urgent: z.boolean().default(false)`, which the pools read through
  `run.item`. Of the flows, only the idea flow declares `urgent` in its `input`, to hand it to what
  it files. The owner, or the lead agent for him, marks an item urgent by editing that field.

## Constraints

- Every filing a flow makes is keyed from the filing item's key, so a second evaluation files none
  twice. The items an item waits for are the exception: the flow files each under the key that
  triage names, so the filing binds to the item that already holds that key.
- A build's open item files once for its repo and title, however many rounds report it.
- An open item names another repo, and the flow files it there. One that names no repo, or the item's
  own, is never filed.
- The flow merges only a head that review passed, that `changed-paths` listed, and, when a path
  is owner-held or GitHub cut the list of changed paths short, that the owner's `goAhead` named.
  Each of those heads goes in the merge's `heads`.
- A `goAhead` or `ruling` message for another pull request or head is skipped, never applied, as is an
  `unblock` for another build.
- An `answer`, `attendedDesign`, `goAhead`, `ruling` or `unblock` message whose sender (`by`) is neither the
  owner nor his lead agent is skipped, never applied. The server install's middleware names every agent as its own
  caller, so the agent that built a change can't give it a go-ahead or its own design. The owner
  trusts his lead agent to speak for him.
- A `changes` answer sends the build back with the owner's findings, and a later head needs its own
  go-ahead.
- The merge's `checks` hold only noslop's check. The evidence a builder lists gates nothing.
- A rollout child never merges a head its builder flagged.
- An attended design adds no seat: the owner's capacity is his own.

## Decisions

- **The owner hears only through these reports and holds.** Everything else ends silently, as 90 in
  100 of his items should.
- **The go-ahead reads GitHub's list of changed paths** for what the owner holds.
- **The owner holds skills and readmes, and leaves out `.github/workflows/`.** Skills steer the
  agents. Each README is a package's public front door. A change to `.github/workflows/` merges
  without a go-ahead: CI and the review check it, and the owner doesn't sign off each one.
  [The go-ahead](../../architecture/flows.md#the-go-ahead) lists the exact paths.
- **Triage's `needs-owner` sends a question and awaits the answer,** which reaches triage's next
  run as input. The option turned down is a hold and a retry, which loses the answer.
- **A rollout reports once,** with the flagged remainder, so the owner looks only at what the agents
  found unusual.

## Designer's calls and assumptions

- **Waiting on another item binds to it through a filing under its key.** A filing under a key the
  store holds files nothing and binds the handle to that item, which resolves when it ends. Triage
  names the waited item's key and type, read from boxxy. The option turned down is a hold the owner
  releases, which would reach him for every dependency.
- **The owner-held list adds `AGENTS.md` and `CLAUDE.md` to the skill and readme paths of
  `rules.yaml`'s sign-off rules,** because agent instructions steer the agents as skills do.
- **Audits run weekly at 06:00 UTC on Mondays.** The owner moves the cron with a one-line change.
- **A `landed` report needs `tell: true` on the item.** The owner asks to hear when he files it.

## Accepted risks

- **A triage that names a wrong key for a waited item files a new item under it.** It reaches the
  owner as an unexpected item of the waited type, which he closes; the waiting item then carries on.
- **A child that holds keeps its rollout open.** The owner sees the child's hold, and the summary
  arrives once he settles it.

## Builder decides

- Hold reasons' wording.

## Out of scope

- The steps' contracts and prompts: [steps](./steps.md).
- How a report reaches the lead agent, and how the lead agent sends a message:
  [plug-ins](../../architecture/plugins.md) and the lead agent's own skill.
- A mechanical rollout that needs no agent, such as a file sync: another recipe for the child's
  `build`, run as a process through `proc`, added when one is needed.
