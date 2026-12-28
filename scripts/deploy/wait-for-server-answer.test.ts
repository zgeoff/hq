import { expect, onTestFinished, test } from 'bun:test';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { startStubBoxxyServer } from '../test-utils/start-stub-boxxy-server.ts';
import { waitForServerAnswer } from './wait-for-server-answer.ts';

// Each wait runs on a fake clock that the test steps through every pause, so the time it reports
// is the pauses alone.
function setupTest() {
  const clock = createFakeClock();

  return {
    wait: async (url: string, bounds: Parameters<typeof waitForServerAnswer>[1]) => {
      let settled = false;

      const waiting = (async () => {
        try {
          return await waitForServerAnswer(url, bounds, clock);
        } finally {
          settled = true;
        }
      })();

      await runClockUntil(clock, () => settled, { maxMs: 60_000 });

      return waiting;
    },
  };
}

test('it reports an answer when the server answers with an error status', async () => {
  const server = startStubBoxxyServer();

  const outcome = await setupTest().wait(server.url, { tries: 1, timeoutMs: 1000, pauseMs: 0 });

  expect(outcome).toStrictEqual({ kind: 'answered' });
});

test('it reports no answer, with the refused connection, when nothing listens on the port after every try', async () => {
  const outcome = await setupTest().wait('http://127.0.0.1:9', {
    tries: 2,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({ kind: 'no-answer', lastFailure: 'ECONNREFUSED', waitedMs: 0 });
});

test('it reports an answer when the server answers with a redirect to a port nothing listens on', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => Response.redirect('http://127.0.0.1:9/', 302),
  });

  onTestFinished(() => server.stop(true));

  const outcome = await setupTest().wait(server.url.origin, {
    tries: 1,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({ kind: 'answered' });
});

test('it reports no answer, with the timeout, when the server takes longer than the limit on each try', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Promise<Response>(() => {}),
  });

  onTestFinished(() => server.stop(true));

  const outcome = await setupTest().wait(server.url.origin, {
    tries: 2,
    timeoutMs: 50,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({ kind: 'no-answer', lastFailure: 'TimeoutError', waitedMs: 0 });
});

test('it reports the time it waited, pauses included, when no try gets an answer', async () => {
  const outcome = await setupTest().wait('http://127.0.0.1:9', {
    tries: 3,
    timeoutMs: 1000,
    pauseMs: 2000,
  });

  expect(outcome).toStrictEqual({
    kind: 'no-answer',
    lastFailure: 'ECONNREFUSED',
    waitedMs: 4000,
  });
});

test('it reports the failure of the last try when the tries fail in different ways', async () => {
  // One listener stays bound for both tries: it drops the first connection, and holds the second.
  let connections = 0;

  const listener = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: (socket) => {
        connections += 1;

        if (connections === 1) {
          socket.end();
        }
      },
      data: () => {},
    },
  });

  onTestFinished(() => {
    listener.stop(true);
  });

  const outcome = await setupTest().wait(`http://127.0.0.1:${listener.port}`, {
    tries: 2,
    timeoutMs: 200,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({ kind: 'no-answer', lastFailure: 'TimeoutError', waitedMs: 0 });
});

test('it rejects a negative limit on each try', async () => {
  await expect(
    waitForServerAnswer(
      'http://127.0.0.1:9',
      { tries: 1, timeoutMs: -1, pauseMs: 0 },
      createFakeClock(),
    ),
  ).rejects.toThrow();
});
