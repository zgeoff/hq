# The atc plug-in

`@zgeoff/boxxy-atc` joins boxxy to atc. Its worker, `atc-session`, runs each agent attempt as a
headless Claude Code session that atc hosts on an imp. Its reporter, `atc-message`, sends boxxy's
reports to an atc session as atc messages. Read [Plug-ins](./plugins.md) for how the plug-in's two
entries split, and for the server install's configuration.

## The atc worker

Through the worker, boxxy sees each attempt and its outcome, and atc owns the session, its turns and
its machine. Each of hq's agent entries runs Claude Code. Set these in a recipe on the worker:

| Setting  | What it names                                                                    |
| -------- | -------------------------------------------------------------------------------- |
| `agent`  | an atc agent entry, which holds the harness, its credential and its GitHub role  |
| `daemon` | the atc daemon the session starts on; optional, the gateway's default without it |
| `target` | the daemon's target the session runs on, such as an imp target                   |
| `model`  | the model, which atc checks against what the agent entry allows                  |
| `effort` | `low`, `medium`, `high` or `max`                                                 |
| `prompt` | a prompt file in the deployment; its template reads the run's input              |
| `skills` | skill names from the pinned skills source                                        |
| `tools`  | the agent's whole built-in tool inventory                                        |

Set the skills source once, in the deployment's settings for the plug-in:
`{ 'boxxy-atc': { skills: { source, ref } } }`, with `ref` a full commit hash. The worker passes
each recipe skill to atc as the folder `<skillsRoot>/<ref>/skills/<name>`, so keep the source
checked out at each pinned commit under `skillsRoot` on the atc daemon's host. boxxy's dispatch
writes the prompt's content hash and the plug-in's settings into each attempt's `RanWith.inputs`, so
you can read in the record which prompt and skills pin each attempt ran with.

Each port call is one of atc's fleet calls, through the gateway:

| Port call              | Fleet call                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `start`                | `session.spawn` with `mode: 'headless'` and `idempotencyKey` set to the attempt id  |
| `start` with continues | `session.submit` to the earlier attempt's session, keyed by the new attempt's id    |
| `read`                 | `session.get` for the attempt's session, at the attempt's own turn                  |
| `stop`                 | `session.kill`, which the fleet always sends stop-only, so the session stays listed |
| `forget`               | `session.forget` with `stop: true`                                                  |

- The spawn passes the recipe's `agent`, `daemon`, `target`, `model`, `effort`, `skills` and
  `tools`, the prompt rendered from the run's input, and the request's `outcomes`, unchanged, as
  `outputSchema`. It names the session `<step> <item>`, such as `build idea/notes-export/bug`, so
  atc's session list shows which item each session works on.
- The spawn passes `workspace: { kind: 'git', url, sha }` at the recorded `startCommit` on a rerun,
  and `{ kind: 'git', url, ref }` at the repo's default branch on a fresh start or on a rerun of a
  run that recorded no `startCommit`. The worker records the sha atc checked out as `startCommit`.
  atc's `ref` takes a branch by name and resolves no default, so the worker reads each repo's
  default branch from GitHub once, with the read-only token in its configuration.
- An item has one atc session for each chain of attempts that continue each other. A start with
  `continues` submits a turn to the session of the attempt it continues. An attempt is one turn: the
  worker names the attempt's session `<atc session>#<turn>`, and `read` reads that turn alone, even
  after a later submit or a server restart.
- A submit to a session that is gone, `no_such_session` or `session_dead`, spawns a fresh session
  under the same key instead, from the run's input, and sets `fresh: 'true'` in `recorded`. So does
  a continue of a session the worker didn't name, such as an SDK session from before a recipe moved
  to the worker.
- On a try, the worker adds a line after the rendered prompt: "This run is on the try <id>. Push
  only to branches under try/<id>/, and open each pull request as a draft labelled try." boxxy's SDK
  worker adds the same line. The session runs on the recipe's target, on a try as well.
- The `recorded` bag holds `repo`, `startCommit`, `sessionId`, `turn` and `imp`, the name of the
  session's imp.
- The worker refuses a start with `other`, before it calls GitHub or atc, so the attempt fails and
  the item goes on hold. It refuses when the run names no repo, when the run's repo is outside its
  `repos` setting, or when the recipe names skills and the deployment names no skills source. Set
  `repos` to the server install's repo list, the same list the merge job may write to, as
  [the server install](./plugins.md#the-server-install) shows. The worker ignores case when it
  compares repos. To build in another repo, add it to that list.

`read` reads the turn with `session.get`, on dispatch's schedule, and subscribes to no event. When
`read` answers `gone`, dispatch returns an attempt that started as `lost`, and sends the start
again, under the same key, for an attempt that has no session yet. `read` answers by the turn's
state and how it ended:

| The turn                                     | `read` answers                                                    |
| -------------------------------------------- | ----------------------------------------------------------------- |
| queued or running                            | `going`, with the session's last activity and usage `unavailable` |
| ended `result`                               | `done`, with `output.result`'s outcome and value, and the usage   |
| ended `result` with no valid `output.result` | `failed`                                                          |
| ended `done`, as a terminal turn does        | `failed`                                                          |
| ended `failed` with `agent_error`            | `failed`, with the detail and the usage when the end carries one  |
| ended `failed` with `usage_limit`            | `not-now`, with the detail, so dispatch returns the attempt       |
| ended `failed` with `host_unavailable`       | `not-now`, with the detail, so dispatch returns the attempt       |
| ended `failed` with `no_result`              | `failed`, with the detail and the usage when the end carries one  |
| ended `failed` with `stopped`                | `failed`; only boxxy's own `stop` ends a turn this way            |
| ended `failed` with `process_lost`           | `gone`                                                            |
| the session isn't listed (`no_such_session`) | `gone`                                                            |
| the session has no such turn                 | `gone`                                                            |
| the attempt has no session yet               | `gone`                                                            |

`read` maps the turn's usage by model to boxxy's usage. atc answers each turn's own usage, so the
worker subtracts nothing. atc counts cache reads and writes apart from the input tokens, and boxxy
counts them inside, so the worker adds them to the input tokens. `costUsd` is the harness's list
price, and the worker passes it on as a list price. `read` reports no `touched`, because an agent's
outcome names a pull request by repo and number, never by GitHub's own id.

The table shows how a start answers each of atc's refusals. When the worker refuses a start for a
reason in the list above, the start answers `other`.

| atc answers                                                                                                   | The start answers                                        |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `target_unavailable`, `host_unavailable`, `broker_not_ready`, `github_unavailable`, `clone_failed`            | `not-now`, so the attempt is returned and spends nothing |
| `daemon_unavailable`, `connection_lost`, `timeout`, `outcome_unknown`, a 5xx that names no code, or no answer | `unknown`                                                |
| any other code, such as `unknown_target`, `unsupported_operation`, `credential_missing` or an `auth_` code    | `other`, so the attempt fails and the item goes on hold  |

After `unknown`, dispatch reads the attempt, which has no session yet, so `read` answers `gone`, and
dispatch sends the start again under the same attempt id. atc answers the resend with the session
and turn that the first send started. The worker reads the repo's default branch from GitHub before
it calls atc. When its token can't read the repo, the start answers `other`. When GitHub is down or
limits the worker's requests, it answers `not-now`. When atc starts a session that the worker can't
hand to dispatch, such as one with no checked-out commit, the worker stops the session before it
refuses the start. `stop` and `forget` answer `absent` for `no_such_session`. When atc's
`session.forget` answers with a confirm token, because the forget would destroy the session's imp,
the worker sends the token back.

Pick a recipe's GitHub role through the atc agent entry it names. The deployment names three entries
and one target, on one daemon:

| Entry or target   | Recipes                                                                         | What the atc daemon's config holds for it                                                                             |
| ----------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `boxxy-read`      | triage                                                                          | a Claude Code entry whose `github-app` auth profile `github-read` holds the `gh-read` role, with `repos: 'all'`       |
| `boxxy-build`     | each build recipe but the bug's, and the design, plan and investigation recipes | a Claude Code entry whose `github-app` auth profile `github-build` holds the `gh-build` role, with `repos: 'session'` |
| `boxxy-build-bug` | the bug build recipe                                                            | the `boxxy-build` entry with the `grafana` MCP server and its auth profile, and without the `op-connect` profile      |
| `geoffcloud-home` | every agent recipe                                                              | the imp target of the atc daemon on the home server, which the recipes name as their `daemon` too                     |

Each role is an impz `github-app` secret of the `zgeoff-agents` App, with the permissions that
cloud's
[identity and credentials doc](https://github.com/zgeoff/cloud/blob/main/docs/architecture/network/identity-and-credentials.md)
lists. `boxxy-read` reads every repo the App is installed on. `repos: 'session'` scopes the
`github-build` grant to the run's repo. impz asks GitHub for installation tokens limited to the
grant's repos, so `boxxy-build` writes only to that repo, over git, REST and GraphQL. `boxxy-build`
reads another repo only when the repo is public. `gh-build` can write under `.github/workflows`.

A bug build, including one from [the alert-firing source](./flows.md#the-alert-firing-source), reads
metrics, logs and alert history through the read-only `grafana` MCP server. The impz broker adds the
server's token to each request, so the token never enters the imp. cloud's
[identity and credentials doc](https://github.com/zgeoff/cloud/blob/main/docs/architecture/network/identity-and-credentials.md)
describes the server and its token. A log line, label or annotation can hold text that an outsider
wrote, and the agent can push code. The bug prompt requires the agent to treat that text as data and
leave it out of anything it publishes. Nothing but the prompt stops an agent that a log line
misleads from publishing what it read, and the owner accepts that risk.

A daemon restart loses each headless turn in flight. The attempt reads `gone`, dispatch returns it
as `lost`, and it runs again. The record shows each attempt. A stopped turn's tokens count on the
session's next turn, when a later attempt in the same chain submits one. The item's cost then stays
right, and only the split between its attempts shifts.

## The atc reporter

In a flow, bind a report, or the `item.held` and `item.ended` facts of the flow's items, to
`atcMessage` with the settings `{ session }`. Set `session` to the qualified ID of the atc session
that receives each message, in the `<daemon>.<incarnation>.<local-id>` form that atc's
`session.list` returns. The reporter renders each delivery as one plain-text message:

- For a report, the message holds the item, its type and the report's name, then each field of its
  value on its own line. When the value's `reply` is a string, the message ends with the
  `boxxy item send` command that answers it, in place of the `reply` line.
- For an `item.held` fact, the message holds the item and the hold's reason, then the commands that
  retry, edit and close the item. `boxxy run retry` retries only the run whose attempts the hold
  used up, so a hold that names no run gets no retry command.
- For an `item.ended` fact, the message holds the item, the reason, and the value the item ended
  with, when there is one.

The reporter sends the message with the fleet's `session.message` through atc's gateway, with
`idempotencyKey` set to `boxxy-report-<sequence>-<session>`. atc holds each key once per grant,
whichever session the message is for, so the reporter puts the session in the key. A delivery resent
while atc holds its key then posts one message, and a fact bound to two sessions posts one to each.
The reporter stops waiting for an answer after a time limit, because the server runs its reporters
one after another. It answers boxxy by the gateway's answer:

| The gateway's answer                                                                | The reporter answers |
| ----------------------------------------------------------------------------------- | -------------------- |
| the message is sent                                                                 | `delivered`          |
| `daemon_unavailable`, `connection_lost` or `timeout`                                | `retry`              |
| no answer in the time limit, or a 5xx that names no atc code, such as a proxy's 503 | `retry`              |
| `no_such_session`, a refused token, a grant without the scope, any other code       | `refused`            |

On `outcome_unknown`, the reporter sends again under a new key made from the delivery's key, because
atc never clears an unknown key. A report may then reach the lead agent twice, but it is never lost.
When the second send also answers `outcome_unknown`, the reporter answers `retry`, and boxxy's
resend takes the same path. The reporter answers any other result of the second send by the table.
atc keeps the key of a sent message for a day, so a delivery that boxxy resends after that can also
post a second copy of the message.

A `refused` answer stops the reporter's stream until the server starts again. To start the stream
again, name a live session or fix the token, then restart the server. boxxy delivers no report or
fact about a try item, so a try never reaches the session.
