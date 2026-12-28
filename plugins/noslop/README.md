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

For `noslopImp`, give the server install the worker:

```ts
import { noslop } from '@zgeoff/boxxy-noslop/server';

const imps = noslop(
  {
    impd: { url: impdUrl, token: impdToken },
    image: 'agent',
    repos: ['acme/kettle'],
    configRepos: ['acme/review-rules'],
    models: {
      codex: { secret: 'codex-chatgpt', paths: codexPaths },
      claude: { secret: 'claude-setup-token', paths: claudePaths },
    },
    appEnv, // `PATH` and the App's keys
  },
  { clock, fetch, spawn, log: console.log },
);
```

For `proc(noslopReview)`, give the process worker the review's body:

```ts
import { buildNoslopReviewBody } from '@zgeoff/boxxy-noslop/server';

// `noslopEnv` holds `PATH`, the App's keys and the adapter's sign-in
const noslopReviewBody = buildNoslopReviewBody({ env: noslopEnv }, { spawn });
```

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for the
review's outcomes, its usage, and how a review runs in an imp.
