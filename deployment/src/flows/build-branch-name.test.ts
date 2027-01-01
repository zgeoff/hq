import { expect, test } from 'bun:test';
import { $ } from 'bun';
import { buildBranchName } from './build-branch-name.ts';

test.each([
  ['a nested key', 'notes/step-05-export', 'boxxy/notes__step-05-export'],
  [
    'a key with a time in it',
    'red-main/example/notes/push/2026-12-19T08:30:00.000Z/501/1',
    'boxxy/red-main__example__notes__push__2026-12-19T08_3a_30_3a_00_2e_000Z__501__1',
  ],
  ['a key with an underscore', 'notes_export', 'boxxy/notes_5f_export'],
  ['the first item of a try', 'try/t_0a1b2c3d4e5f', 'try/t_0a1b2c3d4e5f/try__t_5f_0a1b2c3d4e5f'],
  [
    'an item a try files',
    't_0a1b2c3d4e5f/try/t_0a1b2c3d4e5f/chore',
    'try/t_0a1b2c3d4e5f/t_5f_0a1b2c3d4e5f__try__t_5f_0a1b2c3d4e5f__chore',
  ],
  [
    'a live key with a try in it',
    'notes/try/t_0a1b2c3d4e5f',
    'boxxy/notes__try__t_5f_0a1b2c3d4e5f',
  ],
])('it names the branch of %s', (_case, key, branch) => {
  expect(buildBranchName(key)).toBe(branch);
});

test.each([
  ['a colon', 'alert/a:b'],
  ['a lock suffix', 'notes/part/export.lock'],
  ['two dots', 'notes/v1..v2'],
  ['a space and a tilde', 'notes/a ~b'],
  ['a trailing slash', 'notes/'],
  ['a character outside ASCII', 'notes/café'],
])('it names a branch git accepts for a key with %s', async (_case, key) => {
  const checked = await $`git check-ref-format --branch ${buildBranchName(key)}`.quiet().nothrow();

  expect(checked.exitCode).toBe(0);
});

test('it gives keys that differ only in their punctuation a branch each', () => {
  const keys = ['a/b', 'a-b', 'a_b', 'a.b', 'a:b', 'a__b', 'a/b/c'];

  expect(new Set(keys.map((key) => buildBranchName(key))).size).toBe(keys.length);
});

test('it bounds the branch of a long key with a hash of the whole key, the same on each call', async () => {
  const workflow = `.github/workflows/${'maintenance-'.repeat(16)}checks.yml`;
  const key = `red-main/zgeoff/hq/${workflow}/schedule/2026-12-19T08:30:00.000Z/50103693619/1`;
  const other = key.replace('/1', '/2');
  const branch = buildBranchName(key);

  const checked = await $`git check-ref-format --branch ${branch}`.quiet().nothrow();

  expect({
    length: branch.split('/').at(-1)?.length,
    again: buildBranchName(key),
    other: buildBranchName(other) === branch,
    checked: checked.exitCode,
  }).toStrictEqual({ length: 255, again: branch, other: false, checked: 0 });
});

test('it keeps the branch of a key whose name fits in 255 bytes as it is', () => {
  const key = `chore/${'a'.repeat(248)}`;

  expect(buildBranchName(key)).toBe(`boxxy/chore__${'a'.repeat(248)}`);
});
