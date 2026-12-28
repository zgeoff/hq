import { expect, test } from 'bun:test';
import { createFakeSpawn } from './create-fake-spawn.ts';

test('it exits a command as the test set it, and records the call', async () => {
  const fake = createFakeSpawn();

  fake.setExit('check', { code: 1, stdout: 'red' });

  const child = fake.spawn(['noslop', 'check'], { cwd: '/', env: { KETTLE: 'copper' } });

  const stdout = await child.stdout.text();

  expect({ stdout, exitCode: child.exitCode, calls: fake.calls }).toStrictEqual({
    stdout: 'red',
    exitCode: 1,
    calls: [{ argv: ['noslop', 'check'], env: { KETTLE: 'copper' }, file: null }],
  });
});
