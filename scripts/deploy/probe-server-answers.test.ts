import { expect, onTestFinished, test } from 'bun:test';
import { startStubBoxxyServer } from '../test-utils/start-stub-boxxy-server.ts';
import { probeServerAnswers } from './probe-server-answers.ts';

test('it reports an answer when the server answers with an error status', async () => {
  const server = startStubBoxxyServer();

  const answered = await probeServerAnswers(server.url, { tries: 1, timeoutMs: 1000, pauseMs: 0 });

  expect(answered).toBe(true);
});

test('it reports no answer when nothing listens on the port after every try', async () => {
  const answered = await probeServerAnswers('http://127.0.0.1:9', {
    tries: 2,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(answered).toBe(false);
});

test('it reports an answer when the server answers with a redirect to a port nothing listens on', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => Response.redirect('http://127.0.0.1:9/', 302),
  });

  onTestFinished(() => server.stop(true));

  const answered = await probeServerAnswers(server.url.origin, {
    tries: 1,
    timeoutMs: 1000,
    pauseMs: 0,
  });

  expect(answered).toBe(true);
});

test('it reports no answer when the server takes longer than the limit on each try', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Promise<Response>(() => {}),
  });

  onTestFinished(() => server.stop(true));

  const answered = await probeServerAnswers(server.url.origin, {
    tries: 2,
    timeoutMs: 50,
    pauseMs: 0,
  });

  expect(answered).toBe(false);
});

test('it rejects a negative limit on each try', async () => {
  await expect(
    probeServerAnswers('http://127.0.0.1:9', { tries: 1, timeoutMs: -1, pauseMs: 0 }),
  ).rejects.toThrow();
});
