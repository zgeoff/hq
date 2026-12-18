import { expect, test } from 'bun:test';
import { buildNoslopCheckCommand } from './build-noslop-check-command.ts';

test('it checks the pull request and changes nothing on GitHub', () => {
  expect(buildNoslopCheckCommand('acme/kettle', 12)).toStrictEqual([
    'noslop',
    'check',
    '--pr',
    '12',
    '--repo',
    'acme/kettle',
    '--read-only',
    '--json',
  ]);
});
