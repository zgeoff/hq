import type { Clock } from '@zgeoff/std';

// The server install passes the one list of repos that its merge job takes too.
export interface PepysFeedConfig {
  // the base URL of pepys's private API, which serves `/rpc/feeds/`
  readonly url: string;

  // the exact `owner/name` of each repo whose failing workflows the feed sends
  readonly repos: readonly string[];

  // the request function the feed reads pepys with, such as the global `fetch`
  readonly fetch: typeof fetch;

  readonly clock: Clock;
  readonly log: (line: string) => void;
}
