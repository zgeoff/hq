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
    value: [{ id: 'imp-2', project: 'shop', name: 'web' }],
  });
});

test('it keeps an imp that took the name of the one a removal names by ID', async () => {
  const fake = createFakeImpHost();

  fake.addImp('reviews/rv-1');

  await fake.host.removeImp('reviews/rv-1');

  fake.addImp('reviews/rv-1');

  await fake.host.removeImp('reviews/rv-1', 'imp-1');

  expect([...fake.imps]).toStrictEqual(['reviews/rv-1']);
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

test('it refuses to create an imp of a name it holds', async () => {
  const fake = createFakeImpHost();

  fake.addImp('reviews/rv-1');

  const created = await fake.host.createImp({
    project: 'reviews',
    name: 'rv-1',
    image: 'reviewer',
    memoryMib: 2048,
    maxMemoryMib: 3072,
    backup: false,
    egress: 'none',
  });

  expect(created).toStrictEqual({ kind: 'refused', reason: 'an imp named rv-1 already exists' });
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
