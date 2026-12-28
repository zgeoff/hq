import { expect, onTestFinished, test } from 'bun:test';
import { startStubBoxxyServer } from '../test-utils/start-stub-boxxy-server.ts';
import { waitForServerAnswer } from './wait-for-server-answer.ts';

test('it reports an answer when the server answers with an error status', async () => {
  const server = startStubBoxxyServer();

  const outcome = await waitForServerAnswer(server.url, { tries: 1, timeoutMs: 1000, pauseMs: 0 });

  expect(outcome).toStrictEqual({ answered: true });
});

test('it reports no answer, with the refused connection, when nothing listens on the port after every try', async () => {
  const outcome = await waitForServerAnswer('http://127.0.0.1:9', {
    tries: 2,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({
    answered: false,
    lastFailure: 'ECONNREFUSED',
    waitedMs: expect.any(Number),
  });
});

test('it reports an answer when the server answers with a redirect to a port nothing listens on', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => Response.redirect('http://127.0.0.1:9/', 302),
  });

  onTestFinished(() => server.stop(true));

  const outcome = await waitForServerAnswer(server.url.origin, {
    tries: 1,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(outcome).toStrictEqual({ answered: true });
});

test('it reports no answer, with the timeout, when the server takes longer than the limit on each try', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Promise<Response>(() => {}),
  });

  onTestFinished(() => server.stop(true));

  const outcome = await waitForServerAnswer(server.url.origin, {
    tries: 2,
    timeoutMs: 50,
    pauseMs: 20,
  });

  // two tries of at least 50 ms each, and the pause between them
  expect(outcome).toStrictEqual({
    answered: false,
    lastFailure: 'TimeoutError',
    waitedMs: expect.toBeWithin(115, 2000),
  });
});

test('it reports the failure of the last try when the tries fail in different ways', async () => {
  const closed = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
  const port = closed.port ?? 0;

  await closed.stop(true);

  // Nothing listens for the first try, and a server that never answers listens for the second.
  const opening = setTimeout(() => {
    const hanging = Bun.serve({
      port,
      hostname: '127.0.0.1',
      fetch: () => new Promise<Response>(() => {}),
    });

    onTestFinished(() => hanging.stop(true));
  }, 50);

  onTestFinished(() => {
    clearTimeout(opening);
  });

  const outcome = await waitForServerAnswer(`http://127.0.0.1:${port}`, {
    tries: 2,
    timeoutMs: 50,
    pauseMs: 150,
  });

  expect(outcome).toStrictEqual({
    answered: false,
    lastFailure: 'TimeoutError',
    waitedMs: expect.any(Number),
  });
});

test('it rejects a negative limit on each try', async () => {
  await expect(
    waitForServerAnswer('http://127.0.0.1:9', { tries: 1, timeoutMs: -1, pauseMs: 0 }),
  ).rejects.toThrow();
});
