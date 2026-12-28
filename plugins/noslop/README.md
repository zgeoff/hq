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
bun add @zgeoff/boxxy-noslop
```

Give the server install the `noslop` CLI and its GitHub App's keys. To review on the server, add
noslop's model adapter's sign-in. To review in an imp, add an impd set up as
[the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-review-in-an-imp)
says.

## Usage

List the plug-in in the deployment, and run the review with a recipe on `noslopImp` or
`proc(noslopReview)`:

```ts
import { noslopImp, noslopPlugin, noslopReview, review } from '@zgeoff/boxxy-noslop';
```

Add each one's server side to the plug-ins your server install already has. For the process, add its
body to the processes your process worker already runs:

```ts
import { startServer } from '@boxxy/server';
import { workerProcess } from '@boxxy/worker-process/server';
import { buildNoslopReviewBody, noslop } from '@zgeoff/boxxy-noslop/server';

// for `noslopImp`; `models` names each model's secret and paths, and `appEnv` holds `PATH` and
// the App's keys
const imps = noslop(
  { impd, image: 'agent', repos: ['acme/kettle'], configRepos, models, appEnv },
  { clock, fetch, spawn, log: console.log },
);

// for `proc(noslopReview)`; `noslopEnv` also holds the adapter's sign-in
const noslopReviewBody = buildNoslopReviewBody({ env: noslopEnv }, { spawn });
const proc = workerProcess(
  { root: processRoot, processes: [...processes, noslopReviewBody] },
  { clock, spawn, gitEnv },
);

const server = await startServer({ ...parts, plugins: [...plugins, imps, proc] });
```

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for the
review's outcomes, its usage, and how a review runs in an imp.
