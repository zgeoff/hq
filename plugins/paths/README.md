<div align="center">
  <h1>@zgeoff/boxxy-paths</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-paths"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-paths" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-paths** serves boxxy's `changed-paths` step by asking GitHub which paths a pull
request changed at the requested head.

## Install

```bash
bun add @zgeoff/boxxy-paths
```

## Usage

List the plug-in in the deployment, and run the step with a recipe on `fn(changedPaths)`:

```ts
import { changedPaths, changedPathsStep, pathsPlugin } from '@zgeoff/boxxy-paths';
```

Add the server plug-in to the server install, with a token that reads pull requests and contents,
and writes nothing:

```ts
import { paths } from '@zgeoff/boxxy-paths/server';

const pathsServer = paths({ token: githubReadToken, fetch });
```

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for the
step's outcomes and how it reads GitHub.
