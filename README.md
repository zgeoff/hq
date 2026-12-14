<div align="center">
  <h1>hq</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a>
  </p>
</div>

**hq** is my deployment of [boxxy](https://github.com/zgeoff/boxxy) for my coding agents.

I write down how I want my agents to handle an idea. Figure out what I meant, sketch a design if you
need one, then build, review and merge the change. If I only asked you to look into it, keep your
paws off the code.

Then I say “while you're in there…”

## Packages

- I wrote the [atc plug-in](./plugins/atc/README.md) to give each agent a session on its own imp.
- I use [impz](./plugins/imp-auth/README.md) to tell which imp is calling.
- When it's me, I prove it with a [passkey](./plugins/passkey/README.md).
- I ask [GitHub](./plugins/paths/README.md) which files changed.
- I get [noslop](./plugins/noslop/README.md) to review the pull request.
- I ask [pepys](./plugins/pepys/README.md) how much “while you're in there” cost me.

## Quick start

```bash
bun install
bun run boxxy:check
```

## Checks

CI runs `deadcode`, `format:check`, `lint:full`, `typecheck`, `test`, `boxxy:build` and
`boxxy:check` alongside the [shared checks](https://github.com/zgeoff/tools).

## Layout

- In [deployment](./deployment/), I write the flows and prompts my agents follow.
- In [plugins](./plugins/), I hook up my tools.
- I keep the mock network in [mocks](./mocks/) and run [scripts](./scripts/) from `.github/`.
- I write docs in `docs/` and keep agent instructions in `.agents/` and `.claude/`.

## Documentation

Read the [docs](./docs/README.md) to see how I change the way my agents work without redeploying
boxxy. I keep the [server runbook](https://github.com/zgeoff/cloud/blob/main/docs/runbooks/boxxy.md)
in my cloud repo.
