<div align="center">
  <h1>hq</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a>
  </p>
</div>

**hq** is my deployment of [boxxy](https://github.com/zgeoff/boxxy).

`idea -> ???? -> deployed`

It unifies my whole ecosystem:

- [atc](https://github.com/zgeoff/atc) gives each agent a session
- [impz](https://github.com/zgeoff/impz) gives that session a home
- [noslop](https://github.com/zgeoff/noslop) keeps the slop out
- [wringer](https://github.com/zgeoff/wringer) makes sure it actually works
- [pepys](https://github.com/zgeoff/pepys) tells me things I want to know

## Packages

- [`@zgeoff/boxxy-alert-feed`](./plugins/alert-feed/README.md) — reports firing agent alerts from
  Grafana
- [`@zgeoff/boxxy-atc`](./plugins/atc/README.md) — runs agent sessions and delivers reports
- [`@zgeoff/boxxy-imp-auth`](./plugins/imp-auth/README.md) — identifies agents by their imp
- [`@zgeoff/boxxy-noslop`](./plugins/noslop/README.md) — reviews pull requests
- [`@zgeoff/boxxy-passkey`](./plugins/passkey/README.md) — lets me sign in with a passkey
- [`@zgeoff/boxxy-paths`](./plugins/paths/README.md) — finds out which files changed
- [`@zgeoff/boxxy-pepys`](./plugins/pepys/README.md) — feeds boxxy's records into pepys
- [`@zgeoff/boxxy-pepys-feed`](./plugins/pepys-feed/README.md) — reports failing workflows from
  pepys

## Quick start

```bash
bun install
bun run boxxy:check
```

## Layout

- In [deployment](./deployment/), I write the flows and prompts my agents follow.
- In [plugins](./plugins/), I hook up my tools.
- I keep the mock network in [mocks](./mocks/) and run [scripts](./scripts/) from `.github/`.
- I write docs in `docs/` and keep agent instructions in `.agents/` and `.claude/`.

## Documentation

Read the [docs](./docs/README.md) to see how I change the way my agents work without redeploying
boxxy. I keep the [server runbook](https://github.com/zgeoff/cloud/blob/main/docs/runbooks/boxxy.md)
in my cloud repo.
