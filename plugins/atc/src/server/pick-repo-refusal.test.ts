import { expect, test } from 'bun:test';
import { pickRepoRefusal } from './pick-repo-refusal.ts';

test.each<[string, string, readonly string[], string | null]>([
  ['a repo in the list', 'acme/notes', ['acme/notes', 'acme/web'], null],
  ['a repo in the list in another case', 'Acme/Notes', ['acme/notes'], null],
  ['a repo listed in another case', 'acme/notes', ['ACME/notes'], null],
  [
    'a repo outside the list',
    'other-org/pty',
    ['acme/notes'],
    "the repo other-org/pty is not one of the deployment's repos; add it to the deployment's repo list to build there",
  ],
  [
    'a repo when the list is empty',
    'acme/notes',
    [],
    "the repo acme/notes is not one of the deployment's repos; add it to the deployment's repo list to build there",
  ],
])('it answers for %s', (_case, repo, repos, refusal) => {
  expect(pickRepoRefusal(repo, repos)).toBe(refusal);
});
