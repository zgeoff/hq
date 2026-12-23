import { expect, test } from 'bun:test';
import { HttpResponse, http } from 'msw';
import { github, network } from '../../../../mocks/network.ts';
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
    files: { 'README.md': 'kettle' },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'main',
    sha: '1111111111111111111111111111111111111111',
  });

  // The fake counts a rename as two changed files and GitHub as one, so the head only adds the file.
  github.commits.seed({
    repo: 'acme/kettle',
    sha: '2222222222222222222222222222222222222222',
    parents: ['1111111111111111111111111111111111111111'],
    files: {
      ...Object.fromEntries(added.map((path) => [path, 'note'])),
      'src/kettle/lid.ts': 'closed',
    },
  });

  github.branches.seed({
    repo: 'acme/kettle',
    name: 'lid',
    sha: '2222222222222222222222222222222222222222',
  });

  github.pulls.seed({ repo: 'acme/kettle', number: 12, id: 9001, head: 'lid' });

  // The fake's comparison lists a rename as a removal and an addition, with no previous name.
  network.use(
    http.get(
      'https://api.github.com/repos/acme/kettle/compare/1111111111111111111111111111111111111111...2222222222222222222222222222222222222222',
      () =>
        HttpResponse.json({
          files: [
            ...added.map((filename) => ({ filename })),
            { filename: 'src/kettle/lid.ts', previous_filename: 'src/lid.ts' },
          ],
        }),
    ),
  );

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

  await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(github.requests.map((request) => `${request.method} ${request.path}`)).toStrictEqual([
    'GET /repos/acme/kettle/pulls/12',
  ]);
});

test('it lists the files of the requested head when a push moves the head between its reads', async () => {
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

  github.intercept(async (_request, answer) => {
    const response = await answer();

    github.branches.update(
      { repo: 'acme/kettle', name: 'lid' },
      { sha: '3333333333333333333333333333333333333333' },
    );

    return response;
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
});
