<div align="center">
  <h1>@zgeoff/boxxy-alert-feed</h1>

  <p>
    <a href="https://www.npmjs.com/package/@zgeoff/boxxy-alert-feed"><img src="https://img.shields.io/npm/v/@zgeoff/boxxy-alert-feed" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md">Documentation</a>
  </p>
</div>

**@zgeoff/boxxy-alert-feed** hands boxxy each Grafana alert that an agent acts on. Its feed reads
Grafana's firing `acts="agent"` alerts every minute. On each read, it delivers an `alert-firing`
event for every alert that has fired for 2 minutes and that no silence or inhibition holds. A held
alert gets no event while it is held, and its item stays open. The source on the event files at most
one bug per alert episode, within
[its filing limits](https://github.com/zgeoff/hq/blob/main/docs/architecture/flows.md#the-alert-firing-source).
After 5 minutes of confirmed absence, the feed closes the alert's item or sends it `alertCleared` if
a run has started. A second feed delivers a `monthly-review` event with the last month's alert
counts, once each month.

## Install

```bash
bun add @zgeoff/boxxy-alert-feed
```

## Usage

Declare the plug-in in the deployment, and write a source on its event. File each alert as a `bug`
keyed with `alertKey.build`, because the feed ends or tells only live bugs under such a key when
their alert clears. Write a source on `monthlyReview` too, keyed by the event's `month`, so a
restart of the feed files no second review:

```ts
import { alertFeedPlugin, alertFiring, alertKey, monthlyReview } from '@zgeoff/boxxy-alert-feed';
```

Add the feeds to the server install, with a Grafana Viewer service account token and a boxxy token
whose caller is `service:alert-feed`. Set `grafana.prometheusUID` when the Prometheus datasource
that scrapes Grafana has a UID other than `prometheus`:

```ts
import { alertFeed } from '@zgeoff/boxxy-alert-feed/server';

const alertFeedServer = alertFeed({
  grafana: { url: 'https://grafana.example.test', token: grafanaToken },
  boxxy: { url: 'https://boxxy.example.test', token: boxxyToken },
  fetch,
  clock: systemClock,
  log: console.log,
});
```

## Documentation

Read
[the plug-ins doc](https://github.com/zgeoff/hq/blob/main/docs/architecture/plugins.md#the-alert-feed)
for the procedures the boxxy token needs, what the feed does when an alert clears, and its log
lines.
