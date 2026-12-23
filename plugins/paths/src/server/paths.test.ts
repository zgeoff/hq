import { expect, test } from 'bun:test';
import { createStubRenameAnswer } from '../../../../mocks/create-stub-rename-answer.ts';
import { github } from '../../../../mocks/network.ts';
import { paths } from './paths.ts';

function setupTest() {
  const server = paths({ token: 'read-only-token', fetch });
  const body = server.functions['changed-paths'];

  return {
    runChangedPaths: (input: unknown) =>
      body?.run(input, {
        settings: {},
        signal: new AbortController().signal,
        attemptId: 'attempt-1',
        try: null,
        timeoutMinutes: null,
      }),
  };
}

test("it lists a renamed file's two paths, at the head it read", async () => {
  const ctx = setupTest();
  const added = Array.from({ length: 100 }, (_, index) => `docs/note-${100 + index}.md`);

  github.tokens.seed({ token: 'read-only-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/kettle', private: true });
  github.collaborators.seed({ repo: 'acme/kettle', login: 'mira', permission: 'read' });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '1111111111111111111111111111111111111111',
    files: { 'src/lid.ts': 'closed' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: {
      ...Object.fromEntries(added.map((path) => [path, 'note'])),
      'src/lid.ts': null,
      'src/kettle/lid.ts': 'closed',
    },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '2222222222222222222222222222222222222222',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });
  github.intercept(createStubRenameAnswer({ from: 'src/lid.ts', to: 'src/kettle/lid.ts' }));

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'listed',
    value: {
      head: '2222222222222222222222222222222222222222',
      paths: [...added, 'src/lid.ts', 'src/kettle/lid.ts'],
      truncated: false,
    },
    touched: ['github:pull_request:9001'],
  });

  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});

test('it fails when the pull request moved past the requested head', async () => {
  const ctx = setupTest();

  github.tokens.seed({ token: 'read-only-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/kettle' });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '1111111111111111111111111111111111111111',
    files: { 'src/lid.ts': 'closed' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: { 'src/boil.ts': 'boil' },
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '3333333333333333333333333333333333333333',
    parents: ['2222222222222222222222222222222222222222'],
    files: { 'src/steam.ts': 'steam' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '3333333333333333333333333333333333333333',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'failed',
    value: {
      reason: `The pull request's head is 3333333333333333333333333333333333333333, not 2222222222222222222222222222222222222222.`,
    },
    touched: ['github:pull_request:9001'],
  });
});

test('it reads no files when the pull request moved past the requested head', async () => {
  const ctx = setupTest();

  github.tokens.seed({ token: 'read-only-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/kettle' });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '1111111111111111111111111111111111111111',
    files: { 'src/lid.ts': 'closed' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: { 'src/boil.ts': 'boil' },
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '3333333333333333333333333333333333333333',
    parents: ['2222222222222222222222222222222222222222'],
    files: { 'src/steam.ts': 'steam' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '3333333333333333333333333333333333333333',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'failed',
    value: {
      reason: `The pull request's head is 3333333333333333333333333333333333333333, not 2222222222222222222222222222222222222222.`,
    },
    touched: ['github:pull_request:9001'],
  });

  expect(github.requests.map((request) => `${request.method} ${request.path}`)).toStrictEqual([
    'GET /repos/acme/kettle/pulls/12',
  ]);
});

test('it lists the files of the requested head when pushes move the head away and back between its reads', async () => {
  const ctx = setupTest();

  github.tokens.seed({ token: 'read-only-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/kettle' });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '1111111111111111111111111111111111111111',
    files: { 'src/lid.ts': 'closed' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: { 'src/boil.ts': 'boil' },
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '3333333333333333333333333333333333333333',
    parents: ['1111111111111111111111111111111111111111'],
    files: { 'docs/guide.md': 'guide' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '2222222222222222222222222222222222222222',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });

  let [head, nextHead] = [
    '2222222222222222222222222222222222222222',
    '3333333333333333333333333333333333333333',
  ];

  github.intercept((_request, answer) => {
    github.branches.update({ repo: 'acme/kettle', name: 'lid' }, { sha: head });

    [head, nextHead] = [nextHead, head];

    return answer();
  });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'listed',
    value: {
      head: '2222222222222222222222222222222222222222',
      paths: ['src/boil.ts'],
      truncated: false,
    },
    touched: ['github:pull_request:9001'],
  });

  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});

test('it says when GitHub cut the list short', async () => {
  const ctx = setupTest();
  const added = Array.from({ length: 301 }, (_, index) => `docs/note-${100 + index}.md`);

  github.tokens.seed({ token: 'read-only-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/kettle' });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '1111111111111111111111111111111111111111',
    files: { 'README.md': 'kettle' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: Object.fromEntries(added.map((path) => [path, 'note'])),
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '2222222222222222222222222222222222222222',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'listed',
    value: {
      head: '2222222222222222222222222222222222222222',
      paths: added.slice(0, 300),
      truncated: true,
    },
    touched: ['github:pull_request:9001'],
  });

  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});
