import { expect, test } from 'bun:test';
import type { contract } from '@boxxy/contract';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import {
  boxxyURL,
  endBoxxyItem,
  fileBoxxyItem,
  readBoxxyItem,
  seedBoxxyToken,
  settleBoxxyRun,
  startBoxxyRun,
} from './boxxy-server-handlers.ts';

function setupTest() {
  seedBoxxyToken('feed-token', 'service:alert-feed');

  const client: ContractRouterClient<typeof contract> = createORPCClient(
    new RPCLink({
      url: '/rpc',
      origin: boxxyURL,
      headers: { authorization: 'Bearer feed-token' },
    }),
  );

  return { client };
}

test('it files a key once, as boxxy dispatch does, and lists only the live items', async () => {
  const ctx = setupTest();
  const filing = { type: 'bug', title: 'A bug', body: '', fields: { repo: 'wren/kite' } };

  const filed = [
    await fileBoxxyItem({ ...filing, key: 'alert/A/f/s' }),
    await fileBoxxyItem({ ...filing, key: 'alert/A/f/s' }),
    await fileBoxxyItem({ ...filing, key: 'alert/B/f/s' }),
  ];

  await endBoxxyItem('alert/B/f/s');

  expect({ filed, listed: await ctx.client.item.list({ live: true }) }).toStrictEqual({
    filed: [['alert/A/f/s'], [], ['alert/B/f/s']],
    listed: { items: [{ item: 'alert/A/f/s', type: 'bug', title: 'A bug', live: true }] },
  });
});

test("it shows a going run in the item's wanted runs and a settled one in its history", async () => {
  const ctx = setupTest();

  await fileBoxxyItem({ key: 'alert/A/f/s', type: 'bug', title: 'A bug', body: '', fields: {} });
  await startBoxxyRun('alert/A/f/s', 'build/1');
  await settleBoxxyRun('alert/A/f/s', 'build/1');
  await startBoxxyRun('alert/A/f/s', 'review/1');

  const [why, history] = await Promise.all([
    ctx.client.item.why({ item: 'alert/A/f/s' }),
    ctx.client.history.pull({ item: 'alert/A/f/s' }),
  ]);

  expect({
    wanted: why.wanted.map((run) => [run.key, run.state]),
    entries: history.entries,
  }).toStrictEqual({
    wanted: [['review/1', 'going']],
    entries: [{ kind: 'attempt', sequence: 1, key: 'build/1' }],
  });
});

test('it records a message by the caller the token names, and a close with its reason', async () => {
  const ctx = setupTest();

  await fileBoxxyItem({ key: 'alert/A/f/s', type: 'bug', title: 'A bug', body: '', fields: {} });

  await ctx.client.item.send({
    item: 'alert/A/f/s',
    message: 'alertCleared',
    value: { at: 'now' },
  });

  await ctx.client.item.close({ item: 'alert/A/f/s', reason: 'It cleared.' });

  expect(readBoxxyItem('alert/A/f/s')).toStrictEqual({
    live: false,
    closeReason: 'It cleared.',
    messages: [{ name: 'alertCleared', value: { at: 'now' }, by: 'service:alert-feed' }],
  });
});

test.each([
  { item: 'alert/missing/f/s', code: 'item_not_found' },
  { item: 'alert/ended/f/s', code: 'item_ended' },
])('it refuses a close of $item with $code', async (row) => {
  const ctx = setupTest();

  await fileBoxxyItem({
    key: 'alert/ended/f/s',
    type: 'bug',
    title: 'A bug',
    body: '',
    fields: {},
  });

  await endBoxxyItem('alert/ended/f/s');

  await expect(
    ctx.client.item.close({ item: row.item, reason: 'It cleared.' }),
  ).rejects.toMatchObject({
    code: row.code,
  });
});
