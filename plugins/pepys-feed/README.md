<div align="center">
  <h1>@zgeoff/boxxy-pepys-feed</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-pepys-feed"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-pepys-feed" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-pepys-feed** reports each failing workflow that pepys's change feed shows. Its feed
follows pepys's `github_workflow_status` table and hands boxxy one `workflow-failing` event for each
failing row.

## Install

```bash
bun add @zgeoff/boxxy-pepys-feed
```

## Usage

Declare the plug-in in the deployment, and write a source on its event:

```ts
import { pepysFeedPlugin, workflowFailing } from '@zgeoff/boxxy-pepys-feed';
```

Add the feed to the server install, with the base URL of pepys's private API and the repos to
follow. Name the same repos that the install's merge job takes:

```ts
import { pepysFeed } from '@zgeoff/boxxy-pepys-feed/server';

const pepysFeedServer = pepysFeed({
  url: 'http://pepys-api.example.test',
  repos: ['wren/kite'],
  fetch,
  clock: systemClock,
  log: console.log,
});
```

Name `github_workflow_status` in the `feeds` of pepys's deployment, so the API serves it.

## Documentation

Read
[the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-pepys-feed)
for when the feed delivers a row and what it does when pepys is out of reach.
