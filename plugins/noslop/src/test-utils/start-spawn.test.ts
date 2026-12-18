import { expect, test } from 'bun:test';
import { startSpawn } from './start-spawn.ts';

test('it runs a command with only the environment it is given', async () => {
  const child = startSpawn(['/bin/sh', '-c', 'echo "$KETTLE"; exit 3'], {
    cwd: '/',
    env: { KETTLE: 'copper' },
  });

  const stdout = await child.stdout.text();

  await child.exited;

  expect({ stdout, exitCode: child.exitCode }).toStrictEqual({ stdout: 'copper\n', exitCode: 3 });
});
