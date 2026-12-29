# How hq fits together

hq is the owner's deployment of [boxxy](https://github.com/zgeoff/boxxy): the steps, recipes, flows
and policy that his boxxy server runs. The deployment is code written with boxxy's kit. The main run
of each merge puts the tip of `main` on the server, so a merge changes what boxxy runs with no
server deploy, once the server's check passes. CI builds and checks the deployment on every pull
request, so a change that fails to build or that `boxxy check` faults can't merge. A change that
narrows a live contract can still merge; read the next section for why. The deployment declares its
steps, the recipes that run them, the item types with their flows, the sources that file items, and
the limits and pools. Read [the deployment design](../design/deployment/README.md) for the audit
flow, which is still to build.

## The path a change takes

Each pull request runs the shared checks and the package scripts listed in `.github/ci.yml`. Among
them, `boxxy:build` bundles the deployment as the server would, and `boxxy:check` checks its
declarations with no live version to compare against. The main run repeats the same checks on the
merged tree. CI can't see the live version, so a change that narrows a live contract can still reach
`main`. The main run's `deploy` job then puts the merged tree on the server: read
[the next section](#how-the-main-run-puts-main-on-the-server) for how. The server builds and checks
it against the live version's contracts, and keeps the live version when the check fails.

## How the main run puts main on the server

The `deploy` job of each push run on `main` waits for the `checks` job to pass, then runs
`bun run ci:put-deployment`. The script, `scripts/deploy/put-deployment.ts`, puts every file that
git tracks under `deployment/` on the server through `boxxy versions put`, keyed by its path inside
`deployment/`, with the checked-out commit as the version's label. boxxy drops a file at
`deployment/__proto__` from a version, so the script fails before the put when git tracks one. It
prints the server's answer, and exits with the CLI's exit code, so a refused put fails the job.

The job runs in the `release` environment, which admits only `main`. The environment holds the
deploy caller's token as the secret `BOXXY_DEPLOY_TOKEN`, and three variables: the server's origin
as `BOXXY_URL`, and the Tailscale federated identity's client ID and audience as
`TS_DEPLOY_CLIENT_ID` and `TS_DEPLOY_AUDIENCE`. The job passes the token and the origin to the
script as `BOXXY_TOKEN` and `BOXXY_URL`, and the script fails when either is unset. The CLI reads
both from the environment it inherits, so the token never reaches a command line, a file or the log.
The repo is public, so keep the server's host in that variable, never in a committed file.

The server has no public route. The job joins the owner's tailnet for the run through a Tailscale
federated identity, which the job's OIDC token proves, so hq stores no Tailscale key. The identity
carries `tag:boxxy-deploy`, and the tailnet policy in the owner's cloud repo grants that tag only
the server's port. A new node reaches the server only once the tailnet has spread its key, so the
script first waits a bounded time for the server to answer any HTTP status, a redirect included, and
fails when it never does.

In the owner's server install, in his cloud repo, the `deploy` caller may call `versions.put` and
nothing else. Before it puts, the script asks origin for the tip of `main`, and puts only when the
checked-out commit is that tip. When `main` has moved on, the script puts nothing and passes,
because the run of the newer commit puts it. So a rerun of an older run never makes an older version
live. When origin has no `main`, the script fails.

The puts run one at a time, and the job is never cancelled, so no put stops halfway. A refused put
leaves the live version as it was, and shows as a red `deploy` job. Rerun the job once the cause is
fixed. Between a plug-in's merge and its publish and server deploy, the server can refuse a put
whose check names a worker, process, function or reporter it can't host, an
[accepted risk of the deployment design](../design/deployment/README.md#accepted-risks).

## The deployment

The `deployment` package is the bundle the server builds. `deployment/deployment.ts` is the file
`boxxy build` starts from, and it re-exports the declaration in `src/index.ts`. The deployment
imports only `@boxxy/kit`, zod, and the main entries of `@boxxy/github`, `@boxxy/reporter-jsonl` and
this repo's plug-ins, except two. `@zgeoff/boxxy-pepys` has a main entry that is a pepys plug-in,
which boxxy's bundler refuses. `@zgeoff/boxxy-alert-feed` waits until the server install hosts its
feed, as [the alert-firing source](./flows.md#the-alert-firing-source) says. The two doors have no
main entry, so the deployment imports neither. The server's check refuses a bundle that imports a
`/server` entry. Read [Steps](./steps.md) for the steps it declares and the rules their contracts
keep, and [Flows](./flows.md) for the item types, flows, recipes, sources, limits and pools.

## Prompts and parts

`deployment/prompts/` holds the prompt text of the agent recipes, and `deployment/parts/` the parts
the build prompts are assembled from. The prompts sit under `deployment/`, because a version holds
only the files under the folder that `boxxy build` runs in. `python3 deployment/parts/assemble.py`
rebuilds each `prompts/build-*.md` from the shared build text and the playbook of its item type, so
edit the parts and rebuild, never a built prompt. The `-v1` prompts are the text that boxxy's old
rules ran, and no recipe reads them.

## Plug-ins and releases

Put each plug-in for the owner's own tools in `plugins/<tool>/`, under the npm name
`@zgeoff/boxxy-<tool>`. Read [Plug-ins](./plugins.md) for `@zgeoff/boxxy-noslop`,
`@zgeoff/boxxy-paths`, `@zgeoff/boxxy-pepys`, `@zgeoff/boxxy-pepys-feed`, `@zgeoff/boxxy-alert-feed`
and the two doors, and [The atc plug-in](./atc.md) for `@zgeoff/boxxy-atc`. The owner publishes each
plug-in's first version by hand. Once the `RELEASE_ENABLED` repo variable is `true`, the main run
packs each public plug-in with no credential, release-please opens and merges a release pull
request, and the publish job sends each version npm lacks through trusted publishing, from the
tarballs the run tested. Add each new plug-in to `release-please-config.json` and
`.release-please-manifest.json` before its first automated release.
