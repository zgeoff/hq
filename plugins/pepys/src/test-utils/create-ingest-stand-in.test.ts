import { expect, onTestFinished, test } from 'bun:test';
import { buildMockItemFiled } from './build-mock-item-filed.ts';
import { createIngestStandIn } from './create-ingest-stand-in.ts';

async function setupTest() {
  const standIn = await createIngestStandIn({ token: 'pepys-token', fetch });

  onTestFinished(() => standIn[Symbol.asyncDispose]());

  return {
    standIn,
    sendFacts: (token: string, facts: readonly unknown[]) =>
      standIn.handleRequest(
        new Request('http://ingest.test/boxxy/facts', {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: JSON.stringify(facts),
        }),
      ),
  };
}

test('it stores a batch that carries the token, and answers stored', async () => {
  const ctx = await setupTest();

  const fact = buildMockItemFiled({ sequence: 4 });

  const response = await ctx.sendFacts('pepys-token', [fact]);
  const body: unknown = await response.json();
  const envelopes = await ctx.standIn.readEnvelopes();

  expect({ status: response.status, body }).toStrictEqual({
    status: 200,
    body: { status: 'stored', stored: 1 },
  });

  expect(envelopes).toStrictEqual([
    expect.objectContaining({
      id: expect.stringMatching(/^event:boxxy:4:[a-f0-9]{64}$/u),
      payload: fact,
    }),
  ]);
});

test('it answers 401 and stores nothing for another token', async () => {
  const ctx = await setupTest();
  const response = await ctx.sendFacts('another-token', [buildMockItemFiled()]);
  const envelopes = await ctx.standIn.readEnvelopes();

  expect(response.status).toBe(401);
  expect(envelopes).toStrictEqual([]);
});
