# Steps, recipes and prompts

Read this before you build a step, a recipe or a prompt. The deployment's steps are the published
contracts of the owner's coding engine: what each step takes, and the outcomes it can end with. A
recipe is one way to run a step, and an agent recipe names its prompt. [Flows](./flows.md) decides
which step runs when; [plug-ins](../../architecture/plugins.md) owns the workers that run them.

## Shape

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

## Contracts

### Shared schemas

These schemas are built, beside the steps in the deployment. Read
[the shapes steps share](../../architecture/steps.md#the-shapes-steps-share) for what each one holds.

### The agent steps

```ts
// deployment/src/steps/build.ts
export const build = defineStep({
  name: 'build',
  input: z.object({
    repo: z.string(),
    title: z.string(),
    body: z.string(),
    acceptance: z.array(z.string()),
    design: z.string().nullable(), // the design's text or its location, when a design ran
    findings: z.array(z.string()), // what the last review, merge, go-ahead or ruling sent back
    notes: z.array(z.string()), // facts about the item, such as the rollout it belongs to
    branch: z.string(), // the branch every build of the item works on
    timeLimitMinutes: z.number().int(), // how long boxxy lets the attempt run
  }),
  outcomes: {
    built: z.object({
      pullRequest,
      head: commitSha, // the full sha the build pushed; review, changed-paths and merge are tied to it
      evidence: z.array(evidence),
      openItems: z.array(openItem),
      unusual: z.string().nullable(), // what a rollout's summary should flag about this repo
      changedFromRequest: z.string().nullable().optional(), // what the request got wrong, and what was built
      friction,
    }),
    blocked: z.object({
      cause: z.enum([
        'refused-action',
        'missing-evidence',
        'wrong-decision',
        'missing-input',
        'too-big',
        'waiting-for-alert-clear',
      ]),
      reason: z.string(),
      pullRequest: pullRequest.nullable().optional(), // the one the build worked on or found
      friction,
    }),
    abandoned: z.object({ reason: z.string(), friction }),
  },
});
```

The other agent steps, each with its input and then its outcomes. Every outcome carries `friction`.

- **`triage`** takes the repo, the repos boxxy manages, the title, the body, the design mode and
  the answer to an earlier question. It ends `accepted` (item type, design mode, body, acceptance,
  the items it waits for, and whether it's urgent when the request asks), `duplicate` (of, adds),
  `declined` (reason, and the pull request or none), `needs-owner` (question) or `split` (parts as
  open items, each naming a managed repo or this one).
- **`design`** takes the repo, the title, the body and the acceptance. It ends `designed` (text,
  location, acceptance, risks, parts filed ready to build, follow-ups), `blocked` (reason) or
  `abandoned` (reason).
- **`audit`** takes the audit's skill name, the repos and the window. It ends `reported` (where the
  report is, a summary, follow-ups).

`investigation` items run the `design` step on the investigation recipe: the answers are the
`designed` text, and unanswered questions say so in it.

### The worker steps

These steps are built. `review` comes with `@zgeoff/boxxy-noslop`, `changed-paths` with
`@zgeoff/boxxy-paths`, and `merge` with `@boxxy/github`. Read
[who serves each step](../../architecture/steps.md#who-serves-each-step) for all three.

### The recipes

Each agent recipe runs on [the atc worker](../../architecture/atc.md#the-atc-worker). In each
recipe's settings, name its atc agent entry and target, its model and effort, its prompt, and its
skills from the pinned skills source.

| Recipe             | Step            | Worker | Model        | Attempts | Timeout |
| ------------------ | --------------- | ------ | ------------ | -------- | ------- |
| `triage-v4`        | `triage`        | atc    | opus, medium | 2        | 20 min  |
| `design-v3`        | `design`        | atc    | opus, medium | 2        | 60 min  |
| `plan-v3`          | `design`        | atc    | opus, medium | 2        | 60 min  |
| `investigation-v3` | `design`        | atc    | opus, medium | 2        | 60 min  |
| `build-<type>-v2`  | `build`         | atc    | opus, medium | 2        | 60 min  |
| `audit-v1`         | `audit`         | atc    | opus, medium | 2        | 90 min  |
| `review-noslop-v2` | `review`        | `noslop-imp` | none         | 2        | 45 min  |
| `changed-paths-v1` | `changed-paths` | `fn`   | none         | 2        | 5 min   |
| `merge-squash-v1`  | `merge`         | `fn`   | none         | 2        | 30 min  |

`build-<type>-v2` is one recipe per item type that runs a build flow, each in its own flow: bug, feature,
designed-feature, improvement, chore, refactor, perf and hillclimb. Each is the shared build text
with the playbook of its type, as `parts/assemble.py` builds them; `improvement` shares the
feature's playbook. `again` is `abandoned` on each recipe of a step that has that outcome, `failed`
on the review and changed-paths recipes, and empty on the triage and audit recipes. Give each agent
recipe the same skill list as its recipe in
[the last `rules.yaml`](https://github.com/zgeoff/hq/blob/d6656b7d01308a4990cf9da304cac0c3408719e4/rules.yaml),
and add `ecosystem` to the triage, design, plan and investigation recipes.

### The prompt contract

- A prompt is a file in `prompts/` that an agent recipe's `prompt` setting names through
  `deploymentFile()`. The version stores it by content hash.
- The prompt's template reads the step's input as JSON through `{{ input }}`, and the item's repo
  through `{{ repo }}`, and nothing else.
- The prompt ends by naming the outcomes the agent may return. The agent returns one as structured
  output, which the step's schemas check.
- The prompt says nothing about tries. On a try, the worker adds the try's branch rule after the
  rendered prompt.

### Where each prompt goes

Start each recipe's prompt from the prompt in `prompts/` that the table names, and make these
changes in every one. Read the step's input through `{{ input }}` in place of the old template
variables, and keep `{{ repo }}`. Drop `item_ref` and `attempt_id`, which have no input field, and
fold the old `outcome` line into `body`. End with the step's outcome as structured output in place
of the close-out. Drop every `boxxy attempt close-out` and `boxxy attempt evidence` line.

| Prompt                                      | Step and recipe              | What else changes                                                                                                    |
| ------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `triage-v1`                                 | `triage`, `triage-v4`        | Setting the kind becomes `accepted` with the item type; the design mode is an input field.                           |
| `design-v1`                                 | `design`, `design-v3`        | `result.set.acceptance` becomes `designed`'s acceptance.                                                             |
| `plan-v1`                                   | `design`, `plan-v3`          | The follow-ups become `designed`'s parts and follow-ups.                                                             |
| `investigation-v1`                          | `design`, `investigation-v3` | The answers become `designed`'s text.                                                                                |
| the six `build-<type>-v1` prompts           | `build`, `build-<type>-v2`   | `evidence`, `openItems` and `friction` are fields of `built`. `findings` arrive as an input field on a send-back.    |
| `design-attended-v1` and `plan-attended-v1` | none                         | The owner runs them in his own session, outside boxxy. boxxy sends `designWanted` with the prompt and awaits `attendedDesign`. |
| `merge-v1`                                  | none                         | `@boxxy/github`'s `merge` step merges, and its recipe and the flow hold the merge rules.                             |
| `review-run`                                | none                         | The `noslop-imp` worker replaces it.                                                                                |
| none                                        | `audit`, `audit-v1`          | A new prompt, after the first build. It loads the audit skill that the input names.                                  |

`build-feature-v1` splits in two: `build-feature-v2` builds a feature from the design its flow's
`design` step returned, and `build-designed-feature-v2` builds one part of a design, from the
`## Design` section of the part's body. `build-improvement-v2` starts from the feature playbook.

### The rules every prompt follows

Every prompt, every part and every skill a recipe loads agrees with these rules.

**What the agents work by**

1. **Ask the owner for authority, not labour.** Agents file items, rebase, fix and clean up. The
   owner decides and approves.
2. **Agents decide.** The owner sets the high-level architecture and the stack. When an item leaves
   either open, triage routes it to an attended design, and never routes an attended item back to
   an agent. When triage can't tell what outcome an item asks for, it ends `needs-owner` with its
   question. When an item's fix belongs in a repo boxxy doesn't manage, triage ends `needs-owner`
   with what the owner needs to take the fix there: the diagnosis, the reproduction and any patch.
   boxxy never builds, pushes or files anything in that repo. Every other agent makes each choice
   itself and records it with its reason, and never stops mid-run to ask.
3. **Each item is the whole brief.** The next agent has nothing else, so a step's outcome hands over
   everything the next step needs.
4. **Finish the item, and file nothing beside it.** A builder fixes every defect it meets in the same
   pull request, and extends `bun verify` there when the setup can't drive the change. It leaves alone
   a failure that the design names under `## Left out`, unless the item isn't finished without the
   fix, the build makes the failure more likely, or the owner asks for the fix. It leaves a gap in
   what `bun verify` drives only when no stand-in could show the
   behaviour and a test covers the rest. It reports work as an open item only when the work has to
   be done in another repo and the item isn't finished without it, and it names that repo in the
   open item. It makes each open decision itself and records it. A designer lists in `followUps`
   the work it notices that the item doesn't need, apart from what is under `## Left out`, and the
   owner chooses what to file.
5. **Evidence, not votes.** Rest each claim on a run, a test or a check, and label a suspected cause
   as suspected.
6. **Done means proven.** A pull request is done when its checks are green on the latest push and
   every review finding is closed. A builder closes a finding by fixing its defect everywhere the
   change has it, by showing that the finding is wrong or that nobody would meet the failure, or by
   accepting a risk with a reason, and never defers one. noslop judges each answer.
7. **Lean the way the engineering principles say.** Every design and build agent loads the
   `engineering-principles` skill. The designer of a feature says how big the problem is and designs
   the simplest change that fixes all of it. The designer and the builder put each failure they find,
   and each review finding, through the skill's risk test. Under `## Left out`, the designer names
   each failure that matters by that test, when it is there today, the item doesn't ask about it and the
   design doesn't make it more likely. The designer also lists the
   risks the design accepts; a builder answers a finding about a listed risk `accepted-risk` and
   cites the design's entry, unless the build made that risk worse. The builder answers a finding
   about a failure under `## Left out` the same way. A break of a written rule is a
   defect, so the builder fixes it.
8. **Agents don't idle.** An agent's attempt ends when its own work is done. boxxy waits on CI.

**How a prompt is written**

1. Tell the agent what the work is and what done means, and name the skill that shapes each output.
2. Put only the engine's own rules in a prompt: the item, the playbook for its type, the outcome to
   end with, and how to prove the criteria. Leave every other rule to the repo's AGENTS.md, a skill
   or the pull request template. When a prompt would need to override a skill, fix the skill.
3. When agents trip on a tool, change the tool, and treat a prompt line that works around it as a
   bug in the tool.
4. Add a line only when transcripts show agents making the mistake without it, and remove it once
   the cause is fixed.
5. Write the rule, and leave out the incident behind it.
6. Keep notes to facts about the item. Keep instructions about tools out of notes.

**Acceptance and proof**

- Design writes the acceptance criteria, and triage writes them for a type with no design. Each
  criterion is one plain sentence about what someone would see when the work is done, and never says
  how to prove it.
- The builder proves each criterion with one proof, and lists it in `evidence`: a test, or a live
  check such as a command, with what the builder saw. The builder cites no CI check. The merge waits
  for noslop's check and each check the base branch requires.
- The builder runs a long command in the background, pushes and opens the pull request ready
  before it reviews and verifies, so CI runs meanwhile, and pushes again for what the review and
  verify change. After a send-back it pushes first, then verifies again only what the fix changed.
- Until the pull request is open, the builder pushes its branch as it finishes each piece, because
  no CI runs on the branch until then. Near its time limit, it writes what is
  left in the message of a last commit, pushes what it has, and ends `abandoned`, so boxxy runs the
  build again on the same branch.
- A feature too big for one pull request keeps one part for its own item, and lists each other part
  in `designed` as a part ready to build, linked only to the part it can't start without.
- A doc-only item ends with suggested follow-ups, which it files none of: the owner picks.
- A skill change reaches agents when its pin moves. The pin moves in the same change as the prompts
  that depend on the new skill text.

## Constraints

- An agent ends its attempt with its outcome as structured output, parsed by the step's schemas.
  No prompt tells an agent to call boxxy to finish or to record evidence.
- Triage's `accepted` names only one of these item types: bug, feature, improvement, chore,
  refactor, perf, hillclimb, design and investigation.
- A review counts only for the head it names, which a push can make newer than the requested one.
  The flow never sends a build the findings of another head, and puts the head a pass names in the
  merge's `heads`, where the merge refuses one that isn't current.
- The first review of a pull request is a full review. Each later round checks only the answers to
  the open findings, except in the cases that
  [the rounds of a build](../../architecture/flows.md#the-rounds-of-a-build) lists.
- `changed-paths` ends `listed` with `truncated: true` when GitHub cuts the list short, and the flow
  then treats the change as touching an owner-held path.

## Decisions

- **A typed outcome replaces the close-out.** The agent's structured output is checked by the step's
  schema, and the SDK re-prompts on a mismatch.
- **Review runs the review tool as a command,** in an imp of its own, through the `noslop-imp`
  worker. The review agent in `rules.yaml` ran one command and judged nothing, and a command needs no
  session.
- **The changed paths come from GitHub,** through the `changed-paths` step.

## Designer's calls and assumptions

- **Evidence is a field of `built`.** The builder lists each proof in its outcome. The option turned
  down is a call to boxxy during the attempt, which needs a procedure and a token per attempt.
- **`unusual` sits on `built`.** A rollout's summary needs the builder's own note of what was odd
  about a repo, and every build can say none. The option turned down is a separate outcome, which
  would stop the merge.
- **One `design` step serves the design, the plan and the investigation recipes.** Their outcomes
  share a shape: a text, its location, criteria and follow-ups.
- **A recipe whose prompt replaces a `-v1` prompt is named `-v2` or later,** because its prompt ends
  with structured output, where the `-v1` prompt called boxxy to close out.

## Accepted risks

- **A prompt and a skill can drift apart.** The owner sees the drift as agents that misread a
  rule. Find it in the transcripts, and fix it in the next change to the prompt or the skill.

## Builder decides

- The exact fields of each outcome beyond those named, taken from the close-out schemas of the
  prompts `rules.yaml` ran.
- How `parts/` assembles into prompts, and the template syntax that reads a run's input.

## Out of scope

- The order of steps, the send-back budgets and the go-ahead: [flows](./flows.md).
- How each worker runs a step: [plug-ins](../../architecture/plugins.md).
