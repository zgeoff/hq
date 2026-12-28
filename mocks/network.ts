import { afterEach } from 'bun:test';
import {
  boxxyServerHandlers,
  resetBoxxyServer,
} from '@zgeoff/boxxy-alert-feed/test-utils/boxxy-server-handlers';
import {
  grafanaHandlers,
  resetGrafana,
} from '@zgeoff/boxxy-alert-feed/test-utils/grafana-handlers';
import {
  atcGatewayHandlers,
  resetAtcGateway,
} from '@zgeoff/boxxy-atc/test-utils/atc-gateway-handlers';
import { createTestNetwork } from '@zgeoff/testing/fetch';
import { createFakeGitHub } from '@zgeoff/testing/github';

// The GitHub that every test shares. It answers 401 to a token no test seeded.
export const github = createFakeGitHub();

// The one mock network of the test process, which the test preload lists, so every test file gets
// it. A request that no handler matches fails the test. A test adds its own handler with
// `network.use`, and the reset after the test removes it.
export const network = createTestNetwork({
  handlers: [...github.handlers, ...atcGatewayHandlers, ...grafanaHandlers, ...boxxyServerHandlers],
});

afterEach(github.reset);
afterEach(resetAtcGateway);
afterEach(resetGrafana);
afterEach(resetBoxxyServer);
