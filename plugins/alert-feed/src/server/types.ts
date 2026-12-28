import type { Clock } from '@zgeoff/std';
import type { z } from 'zod';
import type { alertFiring } from '../alert-firing.ts';

export interface AlertFeedConfig {
  readonly grafana: {
    // Grafana's root URL, such as `https://grafana.example.test`
    readonly url: string;

    // a Viewer service account token
    readonly token: string;
  };
  readonly boxxy: {
    // the boxxy server's origin, which serves `/rpc`
    readonly url: string;

    // a token whose caller may call item.list, item.why, history.pull, item.close and item.send
    readonly token: string;
  };

  // the request function the feed reads Grafana and calls boxxy with, such as the global `fetch`
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

export type AlertFiringPayload = z.output<(typeof alertFiring)['payload']>;
