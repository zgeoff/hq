import { expect, onTestFinished, test } from 'bun:test';
import { HttpResponse, http } from 'msw';
import { network } from '../../../../mocks/network.ts';
import { buildMockAttemptSettled } from '../test-utils/build-mock-attempt-settled.ts';
import { buildMockItemFiled } from '../test-utils/build-mock-item-filed.ts';
import { createIngestStandIn } from '../test-utils/create-ingest-stand-in.ts';
import { pepysSink } from './pepys-sink.ts';

async function setupTest() {
  const standIn = await createIngestStandIn({ token: 'pepys-token', fetch });

  onTestFinished(() => standIn[Symbol.asyncDispose]());

  network.use(
    http.post('http://ingest.test/boxxy/facts', (info) => standIn.handleRequest(info.request)),
  );

  return { standIn };
}

test('it sends a batch that pepys stores, and answers stored', async () => {
  const ctx = await setupTest();

  const [sink] = pepysSink({ url: 'http://ingest.test', token: 'pepys-token', fetch }).sinks;
  const facts = [buildMockItemFiled({ sequence: 1 }), buildMockAttemptSettled({ sequence: 2 })];

  const answer = await sink?.send(facts);
  const envelopes = await ctx.standIn.readEnvelopes();

  expect(answer).toStrictEqual({ kind: 'stored' });
  expect(envelopes.map((envelope) => envelope.payload)).toIncludeSameMembers(facts);
});

test('it refuses the sink when pepys refuses its token', async () => {
  await setupTest();

  const [sink] = pepysSink({ url: 'http://ingest.test', token: 'stale-token', fetch }).sinks;

  const answer = await sink?.send([buildMockItemFiled()]);

  expect(answer).toStrictEqual({
    kind: 'refused-sink',
    status: 401,
    reason: expect.stringMatching(/^pepys answered 401: /u),
  });
});

test('it refuses the batch when pepys refuses a fact', async () => {
  await setupTest();

  const [sink] = pepysSink({ url: 'http://ingest.test', token: 'pepys-token', fetch }).sinks;

  const answer = await sink?.send([buildMockItemFiled({ at: 'yesterday' })]);

  expect(answer).toStrictEqual({
    kind: 'refused-batch',
    status: 422,
    reason: expect.stringMatching(/^pepys answered 422: /u),
  });
});

test('it waits for a resend when pepys cannot be reached', async () => {
  network.use(http.post('http://ingest.test/boxxy/facts', () => HttpResponse.error()));

  const [sink] = pepysSink({ url: 'http://ingest.test', token: 'pepys-token', fetch }).sinks;

  const answer = await sink?.send([buildMockItemFiled()]);

  expect(answer).toStrictEqual({ kind: 'retry', reason: expect.any(String) });
});

test('it sends both halves when ingest refuses a large batch', async () => {
  const ctx = await setupTest();

  network.use(
    http.post('http://ingest.test/boxxy/facts', () => new HttpResponse(null, { status: 413 }), {
      once: true,
    }),
  );

  const [sink] = pepysSink({ url: 'http://ingest.test', token: 'pepys-token', fetch }).sinks;
  const facts = [buildMockItemFiled({ sequence: 81 }), buildMockAttemptSettled({ sequence: 82 })];

  const answer = await sink?.send(facts);
  const stored = await ctx.standIn.readEnvelopes();

  expect(answer).toStrictEqual({ kind: 'stored' });
  expect(stored.map((entry) => entry.payload)).toIncludeSameMembers(facts);
});
