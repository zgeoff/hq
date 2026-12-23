# Agent Guidelines

hq is the owner's deployment of boxxy and the home of the plug-ins for his own tools. Read [the overview](docs/architecture/overview.md) to see how its parts fit. Hand back a pull request into `main` with green CI.

When your pull request changes an owner-held file, boxxy merges it only after it gets the owner's go-ahead, even once CI passes. For the list of owner-held files, read [the go-ahead](docs/architecture/flows.md#the-go-ahead).

Ask the owner before you add a repo to [`managedRepos`](docs/architecture/flows.md#the-idea-flow), because boxxy merges its own pull requests in those repos.

## Vision

Aim every design, build and review decision at these goals:

- What the owner asks for gets done without him watching it, and he can walk away from a request the moment he files it.
- The backlog holds what the owner chose. An agent finishes the job in front of it, down to the last gap, and never turns what it notices into more work.
- Agents make the calls, from the owner's principles and each repo's vision, and write down why. The owner reads the calls afterwards, and an agent asks first only where a written rule says to.
- Keep every change to the owner's taste, because agents copy whatever is already in a repo.
- Every item ends up done, stopped, or waiting on the owner with a question he can answer from the message alone. When those questions pile up, something in hq is wrong, so fix hq.

## Required reading

Load the skill for the work before starting it, because this file doesn't repeat its rules. The shared skills come from your agent's own install. This repo's project skills are in `.agents/skills/`, and `.claude/skills` links to that folder.

| Skill           | Load before                                                                 |
| --------------- | --------------------------------------------------------------------------- |
| `code-style`    | writing, reviewing, or renaming any TypeScript                              |
| `testing`       | designing, writing, or reviewing tests                                      |
| `docs-writing`  | writing or editing any committed prose: `docs/`, READMEs, this file, skills |
| `ci-design`     | adding, changing, or reviewing a workflow, a job or a step                  |
| `skill-writing` | writing or editing a skill                                                  |
| `cold-read`     | checking a skill you wrote or changed, before its PR                        |
| `deslop`        | editing the prose of a skill you wrote or changed, before its PR            |

Change a shared skill in [zgeoff/skills](https://github.com/zgeoff/skills), never here. Put a rule of this repo's own about code, tests, docs or CI in a `project-<name>` skill beside the shared skill on that topic. Before you write a design or a decision record, load the `design-docs` skill.

When you write or edit a skill of this repo's own, such as a project skill:

1. Load the `skill-writing`, `cold-read` and `deslop` skills.
2. Do every step in the "Check it" section of the `skill-writing` skill. In its last step, tick the Deslop and Cold read lines of the PR template's `## Checks` section, each with the short hash of the commit you checked, and leave the chex line for CI.

## Repo structure

hq is one Bun workspace.

```text
deployment/      the deployment that boxxy builds from main
  src/           the steps, recipes, flows, item types, sources and policy, and the deployment's declaration
  prompts/       one prompt per agent recipe; the -v1 prompts are the text boxxy's old rules ran
  parts/         the shared build text and one playbook per item type, assembled into prompts
plugins/         one package per plug-in, each published as @zgeoff/boxxy-<tool>
mocks/           the test process's one mock network
docs/            the architecture docs, and the design of the parts still to build
scripts/         the knip runner and the CI step scripts
```

## Packages

- Every external version lives once, in the root `workspaces.catalog`. In a package, write `"catalog:"` for an external dependency and `"workspace:*"` for an internal one.
- Pin exact versions, with no `^` or `~` ranges. `bun add` saves exact versions; apply the same rule to hand-written edits.

## Commands

- Rerun the test files you're working on by naming them. The pre-push hook runs the related tests of the files you push, so don't run `bun run test:related` by hand first. Leave folders, lanes and whole suites to CI, because on a small host they are slow and can time out tests your change didn't break.
- `bun run format` fixes formatting.
- lefthook fixes the staged files before a commit. Before a push, it runs the chex baseline, which lints the files you changed, typechecks, runs their related tests and runs the docs checks. Fix what it reports. Run the docs checks when a skill you load has a step for them.
- You may run `bun run lint` and `bun run typecheck` over the whole repo before a push.
- Leave `bun run lint:full`, the type-aware lint, to CI. It can run out of memory on a small host.
- After a change to `deployment/`, run `bun run boxxy:check`. It builds the deployment as the server would and prints every fault, and CI fails on any fault.

## Commits and pull requests

- Every change reaches `main` through a pull request from its own branch. Open it with the repo's pull request template.
- Write each commit message and PR title as a Conventional Commit in the imperative mood, such as "add X". A squash merge makes the PR title the commit subject.
- Write the subject in lower case, file names included, such as `docs: update agents.md`. commitlint and the PR-title check reject a capital letter.
- Never add attribution lines, such as co-author trailers or generator notes.

## Prompts and parts

Read every prompt and every part in full before you change any of them. A change in one place often breaks another. Keep each prompt and part to [the prompt contract](docs/design/deployment/steps.md#the-prompt-contract). Edit a build prompt through its parts, then run `python3 deployment/parts/assemble.py` to rebuild `deployment/prompts/build-*.md`.
