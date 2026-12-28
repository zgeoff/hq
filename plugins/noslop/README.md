<div align="center">
  <h1>@zgeoff/boxxy-noslop</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-noslop"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-noslop" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-noslop** serves boxxy's `review` step by running noslop on the pull request and
reading its result.

## Install

```bash
bun add @zgeoff/boxxy-noslop @boxxy/spawn-subprocess
```

Give the server install the `noslop` CLI, its GitHub App's keys and an impd set up as
[the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-review-in-an-imp)
says. The server needs no model sign-in, because impd keeps the model secrets on its host.

## Usage

List the plug-in in the deployment, and run the review with a recipe on `noslopImp`:

```ts
import { noslopImp, noslopPlugin, review } from '@zgeoff/boxxy-noslop';
```

Add the server side to the plug-ins your server install already has:

```ts
import { startServer } from '@boxxy/server';
import { startSpawn } from '@boxxy/spawn-subprocess';
import { noslop } from '@zgeoff/boxxy-noslop/server';

// `models` names each model's secret and paths, and `appEnv` holds `PATH` and the App's keys
const imps = noslop(
  { impd, image: 'agent', repos: ['acme/kettle'], configRepos, models, appEnv },
  { clock, fetch, spawn: startSpawn, log: console.log },
);

const server = await startServer({ ...parts, plugins: [...plugins, imps] });
```

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for the
review's outcomes, its usage, and how a review runs in an imp.
