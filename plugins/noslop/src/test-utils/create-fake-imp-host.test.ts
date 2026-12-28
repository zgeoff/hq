import { expect, test } from 'bun:test';
import { createFakeImpHost } from './create-fake-imp-host.ts';

test('it lists the imps it holds, and not a removed one', async () => {
  const fake = createFakeImpHost();

  fake.addImp('reviews/rv-old');
  fake.addImp('shop/web');

  await fake.host.removeImp('reviews/rv-old');

  const listed = await fake.host.listImps();

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [{ project: 'shop', name: 'web' }],
  });
});

test('it answers each call of a failed method with the failure', async () => {
  const fake = createFakeImpHost();

  fake.failCalls('listImps', 'unavailable', 'impd is away');

  const listed = await fake.host.listImps();

  expect(listed).toStrictEqual({
    kind: 'unavailable',
    reason: 'impd is away',
  });
});

test('it answers a method again once it is restored', async () => {
  const fake = createFakeImpHost();

  fake.failCalls('listImps', 'refused', 'no grant');
  fake.restoreCalls('listImps');

  const listed = await fake.host.listImps();

  expect(listed).toStrictEqual({ kind: 'done', value: [] });
});

test('it ends a command with what the test says it printed', async () => {
  const fake = createFakeImpHost();

  const started = await fake.host.startCommand('reviews/rv-1', { argv: ['true'], env: {} });

  fake.commands[0]?.end({ stdout: 'done', code: 3 });
  const process = started.kind === 'done' ? started.value : null;

  const read = await Promise.all([new Response(process?.stdout).text(), process?.exit]);

  expect(read).toStrictEqual(['done', { code: 3, signal: null }]);
});
