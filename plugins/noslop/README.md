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

Give the server install the `noslop` CLI, its GitHub App's keys and its model adapter's sign-in.

## Usage

List the plug-in in the deployment, and run the review with a recipe on `proc(noslopReview)`:

```ts
import { noslopPlugin, noslopReview, review } from '@zgeoff/boxxy-noslop';
```

Give the process worker the review's body in the server install:

```ts
import { workerProcess } from '@boxxy/worker-process/server';
import { buildNoslopReviewBody } from '@zgeoff/boxxy-noslop/server';

// `noslopEnv` holds `PATH`, the App's keys and the adapter's sign-in
const noslopReviewBody = buildNoslopReviewBody({ env: noslopEnv }, { spawn });
const proc = workerProcess(
  { root: processRoot, processes: [noslopReviewBody] },
  { clock, spawn, gitEnv },
);
```

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for the
review's outcomes and its usage.
