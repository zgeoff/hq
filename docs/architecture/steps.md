# Steps

A step is one unit of work that a flow starts: its input schema, and the outcomes it can end with,
each with its own schema. The deployment and its plug-ins declare the steps of the owner's coding
engine, and each one is a published contract. The server stores each outcome as its parse returned
it and never parses it again, so a later version's flows read old outcomes as they were stored. Once
a version that holds a step is live, only grow the step's schemas, so that no schema requires a
field an old outcome lacks. Give a change of meaning a new step name. Every outcome of an agent step
carries `friction`: what slowed the agent down, and the change that would fix it.

```mermaid
flowchart LR
  triage --> design
  triage --> build
  design --> build
  build --> review
  build --> changed[changed-paths]
  review --> merge
  changed --> merge
```

Read [Overview](./overview.md) for how the deployment reaches the server, and [Flows](./flows.md)
for the flows that put these steps in order.

## Who serves each step

An agent runs `triage`, `design` and `build`, and returns its outcome as structured output, which
the step's schemas check. The owner's [plug-ins](./plugins.md) declare and serve `review` and
`changed-paths`, with no agent, so neither of their outcomes carries `friction`. `review` takes the
head its last round read as `earlierHead`, and `fixes`, which makes noslop re-check only the open
findings when true. [The rounds of a build](./flows.md#the-rounds-of-a-build) set out when a review
is full.

`merge` comes with `@boxxy/github`. Its input holds the `pullRequest` shape that every step here
uses, so a pull request that any step names passes to the merge unchanged. The input also holds the
heads that must all be current, and the checks required beside the base branch's own. A step the
deployment declares under the name of a plug-in's step takes that step's place, so a step named
`merge` here would replace `@boxxy/github`'s, and one named `review` would replace the noslop
plug-in's.

The `design` step serves the design, the plan and the investigation recipes, which all end with a
text, its location, criteria and follow-ups. `audit` is not declared until the audit flow is built.

## The head a build pushed

`build` ends `built` with the head it pushed, and `review` and `changed-paths` each name the head
they covered, so a flow can tie the review, the changed paths and the merge to one head, and never
merge a newer head on a result for an older one. `changed-paths` reads the paths from GitHub. In a
flow, trust that list over the builder's own account. `changed-paths` ends `listed` with
`truncated: true` when GitHub cut the list short, so a flow can treat the change as touching an
owner-held path.

`build` refuses a `head` or an evidence `commit` that isn't a full 40-character lowercase hex sha.
The refusal fails the attempt at the build step, with a cause that asks for the full sha, so a short
sha never reaches `changed-paths`, `review` or the merge. The rule is a zod refinement, which leaves
the outcome's JSON Schema a plain string, because boxxy refuses a live outcome whose JSON Schema
narrows. The agent's own structured-output check reads only that JSON Schema and never sees the
rule, so ask for the full sha in the build prompt too.

## The shapes steps share

The steps share a pull request, an open item, a piece of evidence, a commit sha, and the friction
list, each in its own module under `deployment/src/steps/`. The pull request is the merge step's own
shape, as described in [the pull request shape](./plugins.md#the-pull-request-shape). A piece of
evidence is the proof a builder chose for one criterion: its `ref` holds what the builder checked,
such as a test's file and name or a command, and its `observed` holds what the builder saw. An open
item is work an agent found and didn't do, which the flow files as an `idea`; its `repo` is the repo
the fix belongs in, when that isn't the item's own. Triage's `accepted` is one of the item types
listed in the `triage` step, in `deployment/src/steps/triage.ts`.

A change to a shared shape changes every outcome that holds it, so only grow a shared shape's JSON
Schema. You may still tighten a shared shape with a refinement, because it leaves the JSON Schema as
it was, and boxxy parses each outcome once, under the version its attempt started in.
