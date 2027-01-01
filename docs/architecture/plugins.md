# Plug-ins

hq's plug-ins serve two of the steps that need no agent, and `@boxxy/github` serves the third,
`merge`. `@zgeoff/boxxy-noslop` serves `review` with a worker that runs noslop on the pull request,
and `@zgeoff/boxxy-paths` serves `changed-paths` with a function that asks GitHub which paths the
pull request changed. Each plug-in that serves a step declares that step, the way `@boxxy/github`
declares `merge`, so the step's schemas live in the plug-in. List each plug-in that serves a step in
the deployment. Keep those schemas to the contract rules in [Steps](./steps.md).

`@zgeoff/boxxy-noslop`, `@zgeoff/boxxy-paths` and `@zgeoff/boxxy-atc` each have two entries. The
main entry declares the plug-in and each step, worker, function and reporter it has, and does no
I/O, so the deployment's bundle can import it. The `/server` entry holds every command, network call
and credential, and only the owner's server install imports it. Two more plug-ins, with a `/server`
entry only, are [the doors](#the-doors), which name the caller of each server call.

`@zgeoff/boxxy-atc` serves no step. Its worker, `atc-session`, runs each agent attempt as a headless
Claude Code session that atc hosts on an imp, and every agent recipe runs on it. Its reporter,
`atc-message`, sends boxxy's reports to an atc session, such as the lead agent's, as atc messages.
Read [The atc plug-in](./atc.md).

```mermaid
flowchart LR
  deployment --> noslopMain["@zgeoff/boxxy-noslop"]
  deployment --> pathsMain["@zgeoff/boxxy-paths"]
  deployment --> atcMain["@zgeoff/boxxy-atc"]
  install[server install] --> noslopServer["@zgeoff/boxxy-noslop/server"]
  install --> pathsServer["@zgeoff/boxxy-paths/server"]
  install --> atcServer["@zgeoff/boxxy-atc/server"]
  noslopServer -->|"create, exec, remove"| impd --> reviewImp[noslop review in an imp]
  noslopServer -->|"noslop post, then noslop check"| noslop
  pathsServer -->|"REST, read-only token"| github[GitHub]
  atcServer -->|"spawn, submit, get, kill, forget, message"| gateway[atc's gateway]
  gateway --> imp[Claude Code in an imp]
  install --> alertServer["@zgeoff/boxxy-alert-feed/server"]
  alertServer -->|"firing agent alerts"| grafana[Grafana]
  alertServer -->|"list, close, send"| boxxy[boxxy's RPC]
  install --> impAuth["@zgeoff/boxxy-imp-auth/server"]
  install --> passkey["@zgeoff/boxxy-passkey/server"]
```

`@zgeoff/boxxy-pepys` serves no step. Its server entry adds a sink that sends boxxy's record to
pepys. Its main entry declares a pepys plug-in, so only the pepys deployment imports it. Boxxy's
deployment bundle never does, and boxxy's bundler refuses it. Read
[the pepys record](#the-pepys-record).

`@zgeoff/boxxy-pepys-feed` serves no step. Its server entry adds a feed that reports each failing
workflow from pepys's change feed. Its main entry declares the event `workflow-failing`, and imports
only `@boxxy/kit` and `zod`, so the deployment's bundle can import it. Read
[the pepys feed](#the-pepys-feed).

`@zgeoff/boxxy-alert-feed` serves no step. Its server entry adds a feed that reports each firing
Grafana alert that an agent acts on. Its main entry declares the event `alert-firing` and the
`alertCleared` message. The deployment imports both for
[the alert-firing source and its bug flow](./flows.md#the-alert-firing-source). Bug build agents
read Grafana through their [atc agent entry](./atc.md#the-atc-worker).

Read [Overview](./overview.md) for how a plug-in reaches npm and the server.

## The pull request shape

Both steps take the pull request as `@boxxy/github`'s merge step shapes it, read from that step's
input, and the deployment's other steps take it from the same place. So a pull request that any step
names passes to the merge unchanged. Give no plug-in a copy of the shape: a copy can drift from the
merge's.

## The review in an imp

The `noslop-imp` worker serves the `review` step, and runs each attempt's review in an imp of its
own. The pull request's content is untrusted, so the imp holds no credential: impd keeps the model
and GitHub secrets on its host, and its broker adds them to the requests each grant allows. The
GitHub secret can only read. The imp has no egress of its own.

```mermaid
flowchart LR
  server[boxxy server] -->|"create, exec, remove"| imp[review imp]
  imp -->|placeholders| broker[impd's broker]
  broker -->|read only| github[GitHub]
  broker --> model[the model's API]
  imp -->|result on stdout| server
  server -->|"noslop post, with the App's keys"| pr[pull request and check]
```

A grant is the worker's permission for one imp to use one secret. A GitHub grant answers 404 for any
repo its list leaves out, a public one too, so it names the reviewed repo and every repo noslop's
config comes from. One grant covers one owner, so those repos must share an owner. Both models'
secrets are granted, so a change of adapter in noslop's config needs no new server configuration.

### What the install provides

The server reaches impd with a token that manages the `reviews` project and can grant a read-only
GitHub App secret named `gh-read` and a secret for each model. The imp's image holds `git`, `noslop`
and both model adapters' CLIs. Codex's grant holds these paths, all under `/backend-api`:
`codex/**`, `wham/accounts/check`, `wham/settings/user`, `wham/statsig/bootstrap`, `ps/mcp`,
`ps/plugins/installed` and `ps/plugins/suggested/codex`. Claude's grant holds `/v1/messages` and
`/v1/messages/count_tokens`.

### The command

The imp clones the repo and runs `noslop review --pr <number> --repo <repo>`, with `--fixes-only`
when the input's `fixes` is true, then `--report json --json`. Without `--fixes-only`, noslop
reviews the whole pull request the first time, and later only the files whose change differs from
the last one it reviewed. noslop runs the reporters its config lists, and the command's
`--report json` overrides them, so the review in the imp posts nothing. The command passes no head,
because noslop refuses `--head` beside `--pr` and reviews the pull request's current head. The
worker doesn't compare that head with the requested one. So `passed` and `changes-requested` carry
the head noslop names. Put that head in the merge's `heads` beside the build's, so the merge refuses
a head that review didn't cover.

### The result

The review in the imp reports only JSON. The server posts that result with `noslop post`, because
posting needs the App's keys. noslop posts the review on the pull request as its App. A pull request
can take over the model or the imp, so the server treats the result as untrusted. It posts only a
result that names the step's own pull request, and `noslop post` refuses a head that isn't the pull
request's current one.

Among the worker's child processes, only `noslop post` and `noslop check` get the App's keys, and
neither runs a model or code from the pull request. A result that names no finding can still be
false, so the merge keeps its required checks. A review that goes wrong while impd still answers
ends `failed`, which a recipe can run again with a fresh imp. A stop takes effect until the post
starts, and a review already being posted still posts.

### The outcomes

The server parses only the fields of noslop's result that it uses, so a field that noslop adds
changes nothing. The review ends this way:

| noslop's result                                                            | Outcome                                                    |
| -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| unreadable, such as on a failed run                                        | `failed`, with the exit code and the last line of stderr   |
| readable, with a failed exit                                               | `failed`, with the exit code and the last line of stderr   |
| a failed model call, which leaves the review partial                       | `failed`, which a recipe can run again                     |
| a finding, a fix that noslop judged not fixed, or a fix it could not judge | `changes-requested`, with one line for each                |
| a finding that noslop's check holds open                                   | `changes-requested`, with one line for each and its reason |
| a check that fails and holds no finding open                               | `changes-requested`, with the check's title                |
| a check that printed no result                                             | `failed`, with the exit code and the last line of stderr   |
| none of these                                                              | `passed`                                                   |

After it posts a review with no failed model call, the server runs
`noslop check --pr <number> --repo <repo> --read-only --json` with the environment of `noslop post`.
The check lists each finding still open on the pull request, an earlier round's too, with the reason
noslop refused its answer. When the check also gives a finding's latest answer, the finding's line
ends with it, so a ruling shows both sides. The review ends `passed` only when noslop's check does.
A builder hears about a finding nobody answered and about an answer noslop doesn't take. Name
noslop's check in the merge's `checks` all the same, because the check can change between the review
and the merge.

The server sums the model calls into one usage entry per provider and model, with no cost, because
noslop prices no call. noslop counts an input token read from the cache apart from its input count,
and boxxy counts it inside, so the server adds the two.

A push before noslop reads the pull request makes the reviewed head newer than the build's. noslop
can post its review of that head before the flow refuses the result. The review is of real code on
the pull request, so it reaches the owner as one extra review comment, and the next round reviews
the head again.

### The imps

The worker keeps its attempts in memory, so after a restart each one reads `gone` and boxxy runs it
again. The reviews' impd project holds nothing but these imps, so the worker removes every imp there
that no live attempt names, when it starts and then at intervals. That sweep is what ends an imp
that a restart or a late create left behind, because impd never expires one. The worker logs a
removal that impd doesn't take, and a later sweep tries it again. When that removal was part of a
forget, the forget fails, so boxxy sends it again. While the server is down, a taken-over imp can
keep spending on the model accounts, up to their limits. When impd is out of room, or out of reach
at the start or during the review, the worker returns the attempt. A returned attempt spends none of
the recipe's attempts, so reviews wait for impd.

## The changed-paths function

The function reads the pull request, and ends `failed` at once when its head is not the requested
head. Otherwise it asks GitHub to compare the pull request's base with the requested head, so a push
after that first read can't change the list. A renamed file lists its old path and its new path. The
function ends `listed` with the requested head, and with `truncated: true` when the pull request
counts more changed files than the comparison lists, because a comparison lists at most 300 files.
Both outcomes report the pull request as touched, as `github:pull_request:<id>` with GitHub's own
id. Put the listed head in the merge's `heads`, so the merge refuses a head pushed after the
function listed.

## The atc plug-in

Read [The atc plug-in](./atc.md) for the atc worker, which runs every agent attempt, and the atc
reporter, which sends boxxy's reports to an atc session.

## The server install

Add `noslop(config, { clock, fetch, spawn, log })` to the install's plug-ins. Its config takes what
[the install provides](#what-the-install-provides), and `appEnv` holds `PATH` and the App's keys.
The worker runs `noslop post` and `noslop check` with `spawn`, such as `startSpawn` of
`@boxxy/spawn-subprocess`.

Add `paths({ token, fetch })` to the install's plug-ins the way you add `@boxxy/github`'s server
plug-in. Give it a token that reads the pull requests and the contents of every repo a flow names,
and writes nothing. Add `atc({ url, token, skillsRoot, githubToken, repos, fetch })`. Set `url` to
atc's gateway URL and `token` to a bearer token whose atc grant holds the `spawn`, `read`, `kill`
and `message` scopes. Set `skillsRoot` to the skills checkouts' folder on the atc daemon's host,
`githubToken` to a read-only token for the metadata of every repo a flow names, and `repos` to the
server install's `owner/name` repos, the same list the merge job may write to. The worker refuses to
start a session in any other repo. Each of these plug-ins, `pepysSink`, `pepysFeed` and `alertFeed`
takes `fetch` and makes every request through it, so pass the global `fetch` from the server's
entry.

## The doors

`@zgeoff/boxxy-imp-auth` names an agent in an imp; `@zgeoff/boxxy-passkey` names the owner. Each is
[boxxy server middleware](https://github.com/zgeoff/boxxy/blob/main/docs/design/boxxy/plugins.md#middleware),
and has only a `/server` entry, because a deployment ships no middleware. Each door skips a call
that already has a caller, so a call made through `call.boxxy` keeps its caller.

### The imp door

Store a secret for boxxy in impz with `--identity`, and grant it to each imp that calls boxxy. The
`--hosts` name of the secret is the host the agent in the imp sends to, such as
`boxxy.imp.internal`. The broker then adds the imp's identity token to each call as the
`imp-identity` header, with that name as the token's audience, and drops any copy the guest sends.
On a secret without `--identity`, the broker adds no header, and the middleware names no imp.

The middleware checks the token with `verifyImpIdentity` from `@impz/client/identity`. It checks
against the trust document of each impd that the configuration pins, with the configuration's
`audience` as the audience. Set `audience` to the secret's `--hosts` name, never to the upstream
that the broker forwards to.

- When the token verifies, the middleware names the caller that the configuration gives the imp,
  such as `lead-agent`. The configuration lists each imp by its issuer and its id, never by its
  name, because impz frees a name when it destroys the imp.
- The middleware refuses a call whose token fails, such as an expired token, a token addressed to
  another host, or one that an impd the configuration doesn't pin signed.
- It passes on a call with no header, and a call from an imp that the configuration doesn't list.

`makeImpAuthMiddleware` throws at start on a configuration that maps an imp to `owner`, lists an imp
by its name, or pins no trust document. Only the passkey door names the owner.

### The passkey door

`@boxxy/auth-oauth` serves the door: the OAuth routes, the owner's passkey sign-in and MCP. The door
hands each `/mcp` request to the `serveMCP` handler that the server install gives it, so the owner's
assistant reaches only the tools that handler serves. The passkey middleware checks a call's bearer
token with the door's `verifyToken`, which answers who holds the token: a `passkey` sign-in or a
`service` client.

- Only a `passkey` token names the caller `owner`. The middleware refuses the call when the grant
  holds no scope for the call's effect, so a read-only grant never writes.
- A service client signs in with its secret and no passkey, so the passkey middleware passes its
  call on unnamed, whatever scopes the client holds. It does the same for a call with a token the
  door never issued. Put `door.middleware` after the passkey middleware, so `door.middleware` names
  the service client `service:<name>`.

## The pepys feed

`pepysFeed({ url, repos, fetch, clock, log })` gives the server one feed, for the event
`workflow-failing`. The event's payload is one failing row of pepys's `github_workflow_status`
table. `repos` holds exact `owner/name` values, and the feed sends the rows of those repos only. The
install passes the list its merge job takes, so the source files no bug for a repo that boxxy can't
merge in. The pepys deployment must name `github_workflow_status` in its `feeds`.

The feed stores nothing. It follows `<url>/rpc/feeds/github_workflow_status` through the redirect to
the consumer's current stream, reads each page from the start, and then reads the stream live. It
reads the pages and the server-sent events itself with the `fetch` and the clock it is given,
because that is one GET and a small parser. pepys ends each live connection after a few minutes.
That is no closed stream: the feed connects again from the offset it reached and keeps its rows.
When the stream itself closes, or a connection breaks, the feed drops its rows and reads again from
the consumer's path.

| When                                     | What the feed does                                                |
| ---------------------------------------- | ----------------------------------------------------------------- |
| it reads up to the stream's tail         | delivers each failing row, in feed order                          |
| a row changes after the tail             | delivers the row if it is failing                                 |
| an hour passes since the tail            | delivers every failing row, and again each hour                   |
| boxxy answers `retry`                    | delivers the row again a minute later, as it is then, if it fails |
| boxxy answers `refused`                  | logs it once for that row state, and carries on                   |
| the stream closes, or pepys sends 410    | reads again from the consumer's path                              |
| pepys answers 404 or 503                 | counts as out of reach, and reads again after a wait              |
| pepys sends no bytes for the quiet limit | ends the connection, and reads again                              |

The feed delivers one row at a time and waits for each answer. It reads a row's state when the row's
turn comes, so a change that arrives during a slow delivery is never lost. The wait between reads
starts at a second, doubles with each read that opens no live connection, and stops at a minute.

The feed validates each row with a schema of its own. It logs a row that doesn't parse by its key
and skips it, and ignores a message of another table, such as `link`. It logs a lost connection, and
logs again at a fixed interval while pepys stays out of reach. A log line holds the repo, the
workflow path and the run's ID, and never a payload.

`stop` ends the open connection and each timer, waits for the delivery in hand, and delivers nothing
after that.

## The alert feed

`alertFeed({ grafana, boxxy, fetch, clock, log })` gives the server two feeds: one for the event
`alert-firing`, and one for the event `monthly-review`, which
[the monthly review](#the-monthly-review) describes. Once a minute, counted from the start of the
last read, the alert-firing feed reads Grafana's firing alerts labelled `acts="agent"`, from
`<grafana.url>/api/alertmanager/grafana/api/v2/alerts`, with `active=true`, `silenced=true` and
`inhibited=true`, and a Viewer service account token. Grafana gives a silenced or inhibited alert
the state `suppressed`. The feed delivers no suppressed alert, and keeps its item open, so a silence
never reads as a clear.

The feed keys each alert episode `alert/<alertname>/<fingerprint>/<startsAt>`, with the name
URI-encoded, and delivers an alert only once it has fired for a short wait, so a blip files nothing.
boxxy files nothing for a key it holds, so the feed delivers every due alert on every read. It takes
each alert's annotations from its rule, through `<grafana.url>/api/ruler/grafana/api/v1/rule/<uid>`
with the same token, by the alert's `__alert_rule_uid__` label. A rule's annotations are templates
as its author wrote them, and a rendered one can repeat a label value that a workload sets, so the
feed delivers no rendered text. It skips an alert whose rule it can't read and still delivers alerts
whose rules it could read. It also skips an alert whose `repo` label is no `owner/name` pair,
because the build worker would refuse the bug. Before each read, the feed lists boxxy's live bugs
through boxxy's RPC with `boxxy.token`, so a bug filed after the read began is never one it ends.

The feed waits until an alert has been absent for a set time before it acts on the bug, so a
temporarily empty or partial list during a Grafana restart leaves the bug open. It counts time
between consecutive reads that can confirm the alert is missing. It pauses the wait when it can't
list bugs, can't read Grafana or a rule, or sees a firing alert with no key. The feed treats a rule
that returns 404 as deleted and can still confirm clears on that read. When it sees the same episode
again, it resets the wait. It tracks the wait in memory for live bugs, so restarting the feed starts
the wait again.

| The item                                   | What the feed does                        |
| ------------------------------------------ | ----------------------------------------- |
| has no run that started                    | closes it                                 |
| has a run that started, and no message yet | sends it `alertCleared`, with `clearedAt` |
| already holds the feed's `alertCleared`    | nothing                                   |

Name the token's caller `service:alert-feed`, because the feed counts only that caller's
`alertCleared` messages as its own. The message's `clearedAt` records when the feed first confirmed
the alert was missing. The feed reads an item's wanted runs before its history, so a run that
settles between the two reads still counts as started. A wanted run that a worker returned counts as
started too, because a worker can return an attempt after it ran, such as at a usage limit. The
token needs `item.list`, `item.why`, `history.pull`, `item.close` and `item.send`. An item can close
just as its first run starts, and the run then ends with it. An item whose worker is still starting
counts as started, so its run starts on an alert that has cleared.

The feed logs `alert feed: read Grafana, <n> agent alerts firing` on each read that succeeds,
including its rule lookups, and `alert feed: filed an item for <alertname>: <key>` for each item
boxxy files. It skips an alert that lacks a required label or annotation, and logs each distinct
skip line once per run of the feed, with the episode's key when the alert has one. A restart, or a
new reason for the same episode, logs the line again. A read that fails is logged, and the next read
runs on time. While Grafana or boxxy stays out of reach, it logs the outage when it starts and again
at a fixed interval, and logs again when the read succeeds. It logs a rule lookup outage once when
it starts and once when rule lookups succeed again. It logs when a firing alert with no key pauses
clears and when it can identify every firing alert again. Item logs identify the alert by its key.
The feed keeps payloads out of logs.

`stop` ends the read in hand and the timer, and delivers nothing after that.

### The monthly review

boxxy fires no schedule, so the plug-in's second feed keeps its own. Each hour it picks the calendar
month in UTC that ended last, and tries to deliver a `monthly-review` event with that month's
counts. It waits a few minutes into the new month, because the alert feed files an episode's bug
only once it has fired for a short wait. After that wait, each hour's attempt delivers only when
every count reads, and it stops once boxxy files the review. A read that fails, a refusal and a
retry are each logged, and the next hour tries again. When the next month comes due first, the feed
logs `alert feed: the review of <month> was never filed, and the feed moves on to a later month`. A
restart delivers the month again, and boxxy files nothing a second time under the review source's
key, `alert-review/<month>`. The feed reads each count from one place, with the Viewer token:

| Count                                          | Where the feed reads it                                                                                                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| each rule that fired, and how many times       | Grafana's state history, `/api/annotations?type=alert`, counting each change into `Alerting` from a non-firing state                                                                                        |
| each rule's folder and `acts` label            | Grafana's rule list, `/api/prometheus/grafana/api/v1/rules`                                                                                                                                                 |
| the bugs each rule filed, and those open       | boxxy's `bug` items through `item.list`, by the alert key each is filed under, for episodes that began in the month                                                                                         |
| each silence in the month, with reason and end | Grafana's silence API, `/api/alertmanager/grafana/api/v2/silences`, for each silence that overlapped the month and that Grafana still returns; the reason is the silence's comment                          |
| each `owner` and `alert-path` episode          | the same state history, for a rule labelled `acts="owner"` or in the `alert-path` folder                                                                                                                    |
| the posts to the owner's backup channel        | `grafana_alerting_notifications_total` less `grafana_alerting_notifications_failed_total` for the `discord` integration, through the Prometheus datasource `grafana.prometheusUID`, `prometheus` by default |

An episode starts at a change into `Alerting` from a state that isn't firing, and `Recovering`
counts as firing. A rule that fired from an earlier month and changed state in this one appears in
the review, and only the episodes that start in the month add to its count, so it may show 0. A
silence is marked `renewed` when an earlier silence with the same matchers overlapped the month too.
Each `agent` rule that fired gets a bug count, 0 when it filed none. A read of the state history
takes a capped number of changes, and the event's `historyCut` says when it reached that many. A
rule Grafana no longer holds has no folder or `acts` in the event. `backupPosts` is null when
Prometheus holds no sent-notification counter for Discord, so a missing scrape never reads as 0.
Grafana deletes a silence some days after it expires, so a silence that ended early in the month is
missing from its review. When any read fails, the feed delivers nothing, logs
`alert feed: can't count <month> for its review, which the next hour tries again: <reason>`, and
reads again the next hour. It logs `alert feed: filed the review of <month>: <key>` for the item
boxxy files.

## The pepys record

```mermaid
flowchart LR
  outbox[boxxy outbox] -->|"FactSink"| sink["pepysSink, @zgeoff/boxxy-pepys/server"]
  sink -->|"POST /boxxy/facts, service token"| ingest[pepys ingest]
  ingest -->|"read: one envelope per fact"| log[pepys fact log]
  log --> consumer["boxxy_attempt consumer"]
  consumer --> query["boxxy_cost query"]
```

The sink, named `pepys`, posts each batch to `/boxxy/facts` on pepys's ingest: the batch's facts as
one JSON list, in sequence order, with `authorization: Bearer <token>`. Ingest checks the token
against `PEPYS_BOXXY_TOKEN`, so give the server install and pepys the same token. The plug-in's
`read` turns each fact into one pepys envelope, and refuses the whole batch with 422 when one fact
doesn't parse with boxxy's fact schema:

| Envelope field | From the boxxy fact                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`           | `event:boxxy:<sequence>:<sha256>` of the parsed fact, so a restore can reuse a sequence for a different fact |
| `type`         | `boxxy.<type>`, such as `boxxy.attempt.started`                                                              |
| `v`            | `1`                                                                                                          |
| `api`          | `boxxy/1`                                                                                                    |
| `entity`       | `boxxy:attempt:<attempt ID>`, `boxxy:item:<item>` or `boxxy:version:<hash>`                                  |
| `at`           | the fact's `at`                                                                                              |
| `payload`      | the whole fact as boxxy sent it                                                                              |

An attempt's fact is about the attempt, any other fact about an item is about the item, and a fact
about no item is about the deployment version it was decided under. Each fact type goes to one
stream: the attempt facts and `decision.recorded` to `facts.boxxy.attempt`, the deployment version's
facts to `facts.boxxy.version`, and every other type to `facts.boxxy.item`. A `call.refused` fact
about no item keeps the item stream and takes its version as its entity, or `boxxy:version:none`
when boxxy refused it before any version was live. A boxxy release that adds a fact type needs a
release of this plug-in, because until then pepys refuses every batch that holds the new type.

After three seconds without an answer, the sink retries on the next pass. For a 413, it splits a
batch in half and sends the halves in order until they fit or a single fact fails. Only `stored`
advances the cursor.

| Ingest answers                             | The sink answers                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| 200 with `status: 'stored'`                | `stored`                                                               |
| any other 2xx, such as 202 `ignored`       | `refused-batch`                                                        |
| 400, 413, 415, 422 or 500                  | `refused-batch`, because a resend of the same bytes fails the same way |
| 503, any other 5xx, a timeout or no answer | `retry`                                                                |
| 401, or any other 4xx                      | `refused-sink`, because the owner must put the token or the URL right  |

After `refused-batch` or `refused-sink`, boxxy's server logs the refusal and sends pepys nothing
more until it restarts. The facts wait in the outbox, and the restarted server sends the same batch
again, so fix the cause before you restart it.

### Ask about work through MCP

Enable these tools in the Pepys deployment. Agents can read up to 20 matches per page. Repeat the
filters and pass `nextCursor` as `cursor` for the next page.

- Call `pepys_boxxy_cost` with an item ID or an entity the worker touched. Read the charged amount
  and the list price separately. When `attemptsWithoutCost` is positive, the known spend is a lower
  bound. Check `attempts` before interpreting a zero as measured spend.
- Use `pepys_boxxy_timeline` for ended attempts in sequence order, their steps, outcomes and prices.
  An attempt still running has no end record. To check which models an attempt called, inspect its
  `models` field with `pepys_inspect` when the owner enables it.
- Use `pepys_boxxy_compare` to rank items by known spend, including estimates, or attempt count.
  Supply an inclusive `from` and exclusive `until` in UTC. The ranking covers attempts that ended
  during that period, even if the item started earlier or remains open.

### The cost query

The `boxxy_attempt` consumer reads `facts.boxxy.attempt` and keeps one row for each attempt that
settled or was returned, with its usage, its price and the entity IDs it touched. Workers report
each touched ID in pepys's form, such as `github:pull_request:<GitHub's own ID>`, so the ID joins
the attempt to the pull request's own row.

The `boxxy_cost` query takes one entity ID. For `boxxy:item:<item>` it returns every attempt of the
item, and for any other ID every attempt that touched it, from any item. It returns each attempt's
step, outcome, tokens by model and price, and the totals. An attempt whose usage is `unavailable`,
or whose model calls carry no price, counts in `attemptsWithoutCost` and never as 0. When that count
is above 0, `costUSD` is a lower bound. A returned attempt that never started spent nothing.

The consumer runs in pepys's host as a WebAssembly module, so its entry file in `consumers/` imports
only files under `src`, as
[pepys's build doc](https://github.com/zgeoff/pepys/blob/main/docs/architecture/consumers/plug-ins-and-build.md#writing-an-entry-file)
says. `pepys build` writes the consumer's glue into `src/generated/`. After a change to the
consumer's declaration, run `bun run glue` in `plugins/pepys` and commit the glue, because a test
fails on stale glue.

## Tests

The tests fake noslop with the JSON it prints, and GitHub at the HTTP boundary. The `noslop-imp`
worker's tests run it on a fake of its impd port, and the tests of its `/server` entry drive a real
impd on stand-ins from `@impz/testing`. `mocks/network.ts` is the test process's one mock network,
from the bun test preload, with the fake GitHub that `createFakeGitHub` from
`@zgeoff/testing/github` builds. In each test, seed the repos, commits and pull requests that the
fake answers with. Seed each token the test sends too, because the fake answers 401 to a token it
doesn't know.

The atc plug-in's tests run the real gateway client against a stand-in gateway that
`@zgeoff/boxxy-atc/test-utils/atc-gateway-handlers` exports. The stand-in serves the headless
session calls and `session.message` through atc's own fleet contract. Like atc, it holds each keyed
spawn, submit and message once per grant and key, and answers `idempotency_conflict` for a key
resent with another payload. A resent spawn or submit answers the first send's turn. When a test
resends a message that the stand-in took, the test gets the first message's ID with the status
`queued`, because the stand-in never delivers a message. atc answers the message's current status.
The stand-in also refuses these calls, as atc's gateway does: a caller of another major version
(`protocol_mismatch`), a new message to a session whose process is gone (`session_dead`), a forget
of a pinned session (`session_pinned`), and a forget of a live session that doesn't ask to stop it
(`session_live`). The same message sent again after `session_dead` answers `outcome_unknown`, and
another text under its key answers `idempotency_conflict`. In each test, seed the grant, the repos
and the sessions the stand-in answers for. To end a headless turn, call `endAtcTurn`. To make a call
fail, call `refuseAtcCall`. The worker reads each repo's default branch from the fake GitHub, so
seed the repo and the worker's token there too.

The bug flow's tests run triage and the build on the atc worker against the stand-in, with each
start request built from the flow's evaluation as dispatch builds it.

The pepys plug-in's tests run pepys's real ingest routes over a fact log in memory, with
`createIngestStandIn`, and its cost query reads only what ingest stored, through pepys's test store.
A sink test points the sink at the stand-in through the mock network.

The alert feed's tests read a Grafana stand-in from
`@zgeoff/boxxy-alert-feed/test-utils/grafana-handlers`, which honours the list's filters and answers
401 to a token it doesn't know. They read a boxxy stand-in from
`@zgeoff/boxxy-alert-feed/test-utils/boxxy-server-handlers`, which serves boxxy's own RPC contract.
The Grafana stand-in also serves the state history, the rule list, the silences and the Prometheus
query of the backup channel's posts. The alert-firing and alert-review sources' tests run the real
feeds against both stand-ins, and pass a fake clock.

The pepys feed's tests read a local stand-in of pepys's change feed, which speaks its redirect,
pages, server-sent events, keep-alive and closed streams. The feed's rows and its choice of what to
deliver are plain functions, tested with plain data. The tests pass a fake clock, so none sleeps.
