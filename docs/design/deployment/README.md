# The owner's deployment

- **Builds on:** boxxy's rebuild design, in
  [boxxy's design index](https://github.com/zgeoff/boxxy/blob/main/docs/design/boxxy/README.md).
  The kit, flows, reports and messages, the worker port and the facts are boxxy's, and this design
  uses their words.

This repo is the owner's deployment of boxxy: his coding engine, written with boxxy's kit, and
the plug-ins for his own tools. An idea is triaged, designed when it needs a design, built, reviewed
and merged, and the owner hears only what needs him. boxxy's core knows none of it: every step,
prompt, flow and rule of policy lives here, except the `merge` step that `@boxxy/github` serves, and
changes with a merge to `main`, with no server deploy. The plug-ins live here too. The deployment's
bundle carries each main entry it imports, and a plug-in's `/server` code reaches the server only
when the plug-in publishes and the server install is deployed.

Read this index for what the repo holds and how it is built, then the design doc for your part:

- [Steps](./steps.md): the steps, their outcomes as published contracts, recipes and prompts.
- [Flows](./flows.md): the item types, flows, reports, messages, schedules, limits and pools.

Every plug-in in this repo is built. Read [The atc plug-in](../../architecture/atc.md) for the atc
worker and reporter, and [Plug-ins](../../architecture/plugins.md) for the noslop review worker, the
changed-paths function, the doors and the pepys sink.

## Shape

```mermaid
flowchart LR
  stu[the owner's lead agent] -->|"item file, item send"| boxxy[boxxy server]
  source[red-main source] --> boxxy
  boxxy -->|"evaluates"| flows[flows in this repo]
  boxxy -->|"atc worker"| atc[atc: Claude Code in an imp]
  boxxy -->|"noslop-imp worker"| noslop[noslop in an imp]
  boxxy -->|"merge step"| github["@boxxy/github"]
  boxxy -->|"atc reporter"| stu
  boxxy -->|"pepys sink"| pepys[pepys]
```

## Contracts

### What the repo holds

The repo is a Bun workspace with one deployment and one package per plug-in.

```text
deployment/            the bundle that `boxxy build` builds and the deploy job puts on the server
  src/steps/           steps, their outcome schemas, and shared schemas such as `pullRequest`
  src/recipes/         one recipe per way of running a step
  src/flows/           the flows, and the item types that bind them
  src/policy/          limits, pools, and the owner-held path list
  src/index.ts         `defineDeployment`
  prompts/             one prompt per agent recipe
  parts/               the shared build text and the playbooks, assembled into prompts
  test/                flow tests on `@boxxy/testing`, with pulled histories as fixtures
plugins/
  atc/                 @zgeoff/boxxy-atc: the atc worker and the atc reporter
  noslop/              @zgeoff/boxxy-noslop: the review worker
  paths/               @zgeoff/boxxy-paths: the changed-paths function
  imp-auth/            @zgeoff/boxxy-imp-auth: the imp caller proof
  passkey/             @zgeoff/boxxy-passkey: the passkey door
  pepys/               @zgeoff/boxxy-pepys: the pepys sink, and the pepys plug-in that stores the record
  pepys-feed/          @zgeoff/boxxy-pepys-feed: the feed that reports each failing workflow run
```

| Package                   | Imported by                     | Reaches the server by                         |
| ------------------------- | ------------------------------- | --------------------------------------------- |
| `deployment`              | nothing; the server builds it   | the `deploy` job of the main run of its merge |
| each plug-in's main entry | `deployment`                    | the deployment's bundle                       |
| each plug-in's `/server`  | the owner's server install only | npm publish, then a server deploy             |

Read
[How the main run puts main on the server](../../architecture/overview.md#how-the-main-run-puts-main-on-the-server)
for the `deploy` job.

`@zgeoff/boxxy-pepys` is the one exception: its main entry is a pepys plug-in, which the owner's
pepys deployment imports, and `deployment` never imports it.

The owner's server install lives in his cloud repo. It composes `@boxxy/server` with
`@boxxy/github`, `@zgeoff/boxxy-atc/server`, `@zgeoff/boxxy-noslop/server`,
`@zgeoff/boxxy-paths/server`, the two doors' middleware and the pepys sink, and holds their
configuration.

### How work comes in

A bug report, an idea or a request reaches the owner's lead agent, which files an `idea` item with
boxxy's `item.file`, under a key it derives from the report, so a repeat files nothing. Triage then
files the item the idea becomes, as [the idea flow](./flows.md#the-idea-flow) shows. The weekly
audits come from a schedule, after the first build. A source, not the lead agent, files an idea when
a repo's main breaks, as [the red-main source](../../architecture/flows.md#the-red-main-source) shows.

### What replaces each part of `rules.yaml`

- A kind, with its pipeline and recipes, becomes an item type that binds a flow, its recipes and
  its reporters.
- A pipeline's phases and `on:` routes become a flow's code. `{ to: build, max: 3, resume: true }`
  becomes a round loop with `continues` on the next build, `skipWhen` an `if` on the item's fields,
  and `{ hold }` and `{ end }` become `hold(reason)` and `end(reason)`.
- `maxAttempts`, `again` and `timeoutMinutes` become the recipe's `attempts`, `again` and
  `timeoutMinutes`.
- An attended design phase and its seat become a `designWanted` report and an `attendedDesign` message.
- `merge.signoff` path rules become the owner-held path list and the go-ahead in the flow.
- The merge job and `merge.forge` become `@boxxy/github`'s `merge` step.
- `review-run` and the server's review gate become the `review` step on noslop's `noslop-imp` worker.
- Each prompt in `prompts/` becomes a recipe's prompt, as
  [where each prompt goes](./steps.md#where-each-prompt-goes) maps.
- `boxxy attempt evidence` and the close-outs become fields of each step's outcome.
- `skills.ref` and each recipe's `skills` become the atc worker's settings.
- `sleep` goes: an attempt is one headless turn, and a later attempt continues the session with a
  new turn.
- `limits`, `pools` and `concepts` become limits and pools in `src/policy`.
- `scripts/dry-run-rules.ts` becomes `boxxy plan`, and `.github/rules-check` a CI job that runs
  `boxxy build`, `boxxy check` and the flow tests.

### Build order

1. The workspace, the steps and their shared schemas, with no flow, checked by `boxxy check`. The
   same change deletes `rules.yaml`, `scripts/dry-run-rules.ts`, `.github/rules-check/` with
   `.github/workflows/rules-check.yml`, and `docs/pipeline.md`, rewrites the repo's README, and
   keeps `prompts/` and `parts/`.
2. The build flow for `bug`, with its triage, review, changed-paths, go-ahead and merge, carried
   from filed to merged on one real item on boxxy's built-in workers and this repo's plug-ins. Every
   agent recipe runs on `worker-agent-sdk`, the review on noslop's `noslop-imp` worker and the
   changed paths on `fn(changedPaths)`. The merge is `@boxxy/github`'s, `@boxxy/sink-jsonl` keeps the
   record, and every reporter binding, the `item.held` one included, uses `@boxxy/reporter-jsonl`. The
   owner reads the go-ahead report from its file, and answers with `boxxy item send`. The main run's
   `deploy` job puts the tip of `main` on the server: read
   [the overview](../../architecture/overview.md#how-the-main-run-puts-main-on-the-server) for how.
3. Each of the owner's own parts in place of a built-in: the atc worker, which runs every agent
   recipe in place of `worker-agent-sdk`, the atc reporter, and the pepys sink. With the pepys sink
   in place, an agent answers what an item cost from pepys alone.
4. Every other item type, and the rollout.
5. The imp caller proof and the passkey door, in the server install.

The first build ends at step 5. The audit flow, its `audit` step and recipe, and the weekly audit
schedule land in a later build, from the design in [the audit flow](./flows.md#the-audit-flow-and-the-schedules).
Until then the deployment declares no `audit` item type, step, recipe or pool, and no schedule.

## Constraints

- The deployment imports only `@boxxy/kit`, zod, `@boxxy/github`'s main entry, and the main entries
  of `@boxxy/reporter-jsonl` and of this repo's plug-ins except `@zgeoff/boxxy-pepys`; its tests also
  import `@boxxy/testing`. boxxy's check refuses a bundle that imports a `/server` entry.
- A step's outcome schemas only grow once a version with the step is live. A change of meaning takes
  a new step name.
- A recipe's name changes with every change to its prompt, its parts or its settings, as the `-v1`
  suffixes do, so the record ties each attempt to the exact text it ran.
- Every prompt follows [the prompt contract](./steps.md#the-prompt-contract) and
  [the rules every prompt follows](./steps.md#the-rules-every-prompt-follows).
- No file in this repo names a person, a host, a private network or a secret's value: the repo is
  public. A secret is named by its 1Password reference in the server install's configuration.

## Decisions

- **The deployment repo, `zgeoff/hq`, holds the owner's coding engine and his tools' plug-ins,**
  published as `@zgeoff/boxxy-<tool>`. boxxy's repo holds only parts with next to no opinions.
- **The boxxy this repo's `rules.yaml` drove is gone.** Nothing runs it, so the deployment keeps
  none of its data, runs nothing beside it, and needs no cutover.
- **Policy, steps, flows and schedules change with a merge here,** with no server deploy. A
  plug-in's server code changes with a publish and a server deploy.
- **An attended design happens outside boxxy.** The owner designs with an agent in conversation; the
  flow reports that a design is wanted and awaits the message that names the result.
- **The owner's go-ahead is the deployment's code,** read from GitHub's list of changed paths, never
  a boxxy concept.
- **Most work ends silently.** The owner hears of an item only through a hold, a triage question, a
  blocked build, a wanted design, a go-ahead, a ruling, a rollout's summary, an audit's
  follow-ups, or a `landed` report on an item filed asking to hear. His lead agent watches for a
  doc-only item to end, and reads its result.

## Designer's calls and assumptions

- **One workspace holds the deployment and the plug-ins.** A plug-in and the deployment then change
  together in one pull request when a step's contract moves. The option turned down is one repo per
  plug-in, which splits one change across repos.
- **Prompts stay files assembled from parts,** so the agents who edit them keep working the same
  way. The option turned down is prompts as TypeScript strings.
- **The item types keep the kind names of `rules.yaml`,** so the prompts, the playbooks and the
  owner's habits keep their words.

## Accepted risks

- **A plug-in's server code and the deployment can disagree for the time between a merge and a
  server deploy.** The owner sees a version that fails to load, because the check names a worker,
  process, function or reporter the server can't host, and the live version stays the old one. To
  put it right, publish the plug-in and deploy the server.

## Builder decides

- File names under `src/`, and how steps and schemas are split across files.
- The CI job's layout, within the repo's CI rules.
- How the prompt template reads a run's input, within boxxy's worker settings.

## Out of scope

- boxxy's core, its workers and `@boxxy/github`: boxxy's repo.
- atc's headless sessions, its typed fleet contract and the imp it runs in: atc's own docs. Read
  [the atc worker](../../architecture/atc.md#the-atc-worker) for the calls the worker makes.
- The owner's server install and its secrets: his cloud repo.
- A tool that decides on reports for the owner, and a visual view of the system.
- The audit flow and its weekly schedule, in the first build: a later build adds them.

## Open questions

None.
