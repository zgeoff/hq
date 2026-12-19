<div align="center">
  <h1>@zgeoff/boxxy-atc</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-atc"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-atc" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/atc.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-atc** runs each boxxy agent attempt as a headless atc session, and sends an atc
session one atc message for each boxxy report, item hold or item end that a flow binds to it.

## Install

```bash
bun add @zgeoff/boxxy-atc
```

## Usage

List the plug-in in the deployment, with the skills source its recipes load skills from, pinned to a
full commit hash. Run a recipe on `atcSession`, with the atc agent entry and target it runs as:

```ts
import { atcSession } from '@zgeoff/boxxy-atc';

const triageRecipe = defineRecipe(triage, {
  name: 'triage-v1',
  worker: atcSession,
  settings: {
    agent: 'triage-agent',
    target: 'imp',
    model: 'claude-opus-5-5',
    effort: 'medium',
    prompt: 'prompts/triage-v1.md',
    skills: ['work-items'],
    tools: ['Read', 'Grep'],
  },
  attempts: 2,
  timeoutMinutes: 20,
});
```

Bind a flow's reports and facts to `atcMessage` with the session that receives them, by the
qualified ID that atc's `session.list` returns, `<daemon>.<incarnation>.<local-id>`:

```ts
import { atcMessage } from '@zgeoff/boxxy-atc';

const toLead = { via: atcMessage, settings: { session: 'home.3c9a71d2.lead' } };
```

Add the server plug-in to the server install, and set `repos` to the repos its worker may start a
session in:

```ts
import { atc } from '@zgeoff/boxxy-atc/server';

const atcServer = atc({ url, token, skillsRoot, githubToken, repos, fetch });
```

## Documentation

Read [the atc plug-in doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/atc.md) for how
the worker and the reporter use atc, and
[the server install](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-server-install)
for the server plug-in's fields.
