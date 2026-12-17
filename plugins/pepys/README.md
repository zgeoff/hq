<div align="center">
  <h1>@zgeoff/boxxy-pepys</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-pepys"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-pepys" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-pepys** keeps boxxy's record in pepys. Its boxxy sink sends each batch of facts to
pepys's ingest, and its pepys plug-in stores them and answers what an item or a pull request cost.

## Install

```bash
bun add @zgeoff/boxxy-pepys
```

## Usage

List the plug-in and select the tools an agent may call.

```ts
import { defineDeployment } from '@pepys/kit';
import { pepysPlugin } from '@zgeoff/boxxy-pepys';

export const deployment = defineDeployment({
  name: 'home',
  plugins: [pepysPlugin],
  mcp: {
    tools: [
      'pepys_boxxy_cost',
      'pepys_boxxy_timeline',
      'pepys_boxxy_compare',
      'pepys_get',
      'pepys_inspect',
    ],
    kinds: ['boxxy:attempt'],
    fields: { 'boxxy:attempt': ['models'] },
  },
});
```

Add the sink to boxxy's server install, with ingest's URL and the server's service token:

```ts
import { pepysSink } from '@zgeoff/boxxy-pepys/server';

const pepysServer = pepysSink({ url: pepysIngestURL, token: pepysToken, fetch });
```

Give pepys's ingest the same token in `PEPYS_BOXXY_TOKEN`.

## Documentation

Read [the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md) for how
each fact becomes a pepys envelope, how the sink answers, and what the cost query returns.
