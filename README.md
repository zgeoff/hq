<div align="center">
  <h1>hq</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="./docs/README.md">Documentation</a>
  </p>
</div>

**hq** is the owner's deployment of [boxxy](https://github.com/zgeoff/boxxy), the engine that runs
his coding agents.

boxxy's server builds the deployment from `main`, so a merge here changes what boxxy runs, with no
server deploy. The deployment is TypeScript written with boxxy's kit. It triages an idea into an
item of work. It builds, reviews and merges each change, after a design when the change needs one. A
design or an investigation item ends with its design and builds nothing. The deployment runs on
boxxy's built-in workers. Read [the deployment design](./docs/design/deployment/README.md) for the
parts still to build.

boxxy's server runs in the owner's k3s cluster, and
[zgeoff/cloud's runbook](https://github.com/zgeoff/cloud/blob/main/docs/runbooks/boxxy.md) says how
to operate the server.

## Packages

- [`@zgeoff/boxxy-atc`](./plugins/atc/README.md): sends boxxy's reports to an atc session as atc
  messages.
- [`@zgeoff/boxxy-imp-auth`](./plugins/imp-auth/README.md): names the agent in an imp by the imp's
  identity token.
- [`@zgeoff/boxxy-noslop`](./plugins/noslop/README.md): serves the `review` step by running noslop
  on the pull request.
- [`@zgeoff/boxxy-paths`](./plugins/paths/README.md): serves the `changed-paths` step by asking
  GitHub which paths a pull request changed.
- [`@zgeoff/boxxy-passkey`](./plugins/passkey/README.md): names the owner for a call through the
  passkey door.

## Quick start

```bash
bun install
bun run boxxy:check
```

## Checks

CI runs `deadcode`, `format:check`, `lint:full`, `typecheck`, `test`, `boxxy:build` and
`boxxy:check` on each pull request and on `main`, beside the shared checks of
[zgeoff/tools](https://github.com/zgeoff/tools).

## Layout

- `deployment/`: the deployment that boxxy builds: the steps, recipes, flows and policy, the prompt
  text for the agent recipes, and the parts the build prompts are assembled from.
- `plugins/`: the plug-ins for the owner's own tools: the noslop review, the changed paths, the
  report sender for an atc session, and the two doors that name the caller of each server call.
- `scripts/`: the knip runner and the CI step scripts.
- `docs/`: the architecture docs, and the design of the parts still to build.

## Documentation

Read [`docs/`](./docs/README.md) to see how the deployment fits together.
