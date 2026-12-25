<div align="center">
  <h1>@zgeoff/boxxy-passkey</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-passkey"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-passkey" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-passkey** is boxxy server middleware that names the owner for each call made with a
token that `@boxxy/auth-oauth`'s OAuth door issued to a grant he approved with his passkey.

## Install

```bash
bun add @zgeoff/boxxy-passkey @boxxy/auth-oauth
```

## Usage

Open the door in the server install, and put the middleware in the install's list, before the door's
own middleware:

```ts
import { createPublicDoor } from '@boxxy/auth-oauth';
import { makePasskeyMiddleware } from '@zgeoff/boxxy-passkey/server';

const door = await createPublicDoor(doorOptions);
const middleware = [makePasskeyMiddleware(door), door.middleware];
```

The door hands each `/mcp` request to the `serveMCP` handler in `doorOptions`, so the owner's
assistant reaches only the tools that handler serves.

## Documentation

Read
[the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-doors)
for what the middleware names, refuses and passes on.
