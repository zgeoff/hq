import { expect, test } from 'bun:test';
import { HttpResponse, http } from 'msw';
import { network } from '../../../../mocks/network.ts';
import { githubAPIURL, seedPullRequest } from '../test-utils/github-handlers.ts';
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
  const added = Array.from({ length: 100 }, (_, index) => ({ filename: `docs/note-${index}.md` }));

  seedPullRequest({
    repo: 'acme/kettle',
    number: 12,
    id: 9001,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    files: [...added, { filename: 'src/kettle/lid.ts', previous_filename: 'src/lid.ts' }],
  });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toStrictEqual({
    outcome: 'listed',
    value: {
      head: '2222222222222222222222222222222222222222',
      paths: [...added.map((file) => file.filename), 'src/lid.ts', 'src/kettle/lid.ts'],
      truncated: false,
    },
    touched: ['github:pull_request:9001'],
  });
});

test('it fails when the pull request moved past the requested head', async () => {
  const ctx = setupTest();

  seedPullRequest({
    repo: 'acme/kettle',
    number: 12,
    id: 9001,
    base: '1111111111111111111111111111111111111111',
    head: '3333333333333333333333333333333333333333',
    files: [{ filename: 'src/boil.ts' }],
  });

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

test('it fails with no files read when the pull request moved past the requested head', async () => {
  const ctx = setupTest();

  seedPullRequest({
    repo: 'acme/kettle',
    number: 12,
    id: 9001,
    base: '1111111111111111111111111111111111111111',
    head: '3333333333333333333333333333333333333333',
    files: [{ filename: 'src/boil.ts' }],
  });

  network.use(
    http.get(`${githubAPIURL}/repos/acme/kettle/compare/:basehead`, () =>
      HttpResponse.json({ message: 'Service Unavailable' }, { status: 503 }),
    ),
  );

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

test('it lists the files of the requested head after a push moved the head and back', async () => {
  const ctx = setupTest();

  seedPullRequest({
    repo: 'acme/kettle',
    number: 12,
    id: 9001,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    files: [{ filename: 'src/boil.ts' }],
  });

  // the files of a newer head, which GitHub's pull request files list would give mid-push
  network.use(
    http.get(`${githubAPIURL}/repos/acme/kettle/pulls/12/files`, () =>
      HttpResponse.json([{ filename: 'docs/guide.md' }]),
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
      paths: ['src/boil.ts'],
      truncated: false,
    },
    touched: ['github:pull_request:9001'],
  });
});

test('it says when GitHub cut the list short', async () => {
  const ctx = setupTest();
  const files = Array.from({ length: 301 }, (_, index) => ({ filename: `docs/note-${index}.md` }));

  seedPullRequest({
    repo: 'acme/kettle',
    number: 12,
    id: 9001,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    files,
  });

  const result = await ctx.runChangedPaths({
    pullRequest: { repo: 'acme/kettle', number: 12 },
    head: '2222222222222222222222222222222222222222',
  });

  expect(result).toMatchObject({ outcome: 'listed', value: { truncated: true } });
});
