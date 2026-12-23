import { expect, test } from 'bun:test';
import { createStubRenameAnswer } from './create-stub-rename-answer.ts';
import { github } from './network.ts';

test('it lists a moved file once in a comparison, with its previous name', async () => {
  github.tokens.seed({ token: 'read-only-token', user: 'mira' });

  github.repos.seed({
    fullName: 'acme/kettle',
    private: true,
    files: { 'README.md': 'kettle', 'src/lid.ts': 'closed' },
  });

  github.collaborators.seed({ repo: 'acme/kettle', login: 'mira', permission: 'read' });

  github.pulls.seed({
    repo: 'acme/kettle',
    number: 12,
    head: 'lid',
    files: { 'docs/note.md': 'note', 'src/lid.ts': null, 'src/kettle/lid.ts': 'closed' },
  });

  github.intercept(createStubRenameAnswer({ from: 'src/lid.ts', to: 'src/kettle/lid.ts' }));

  const response = await fetch('https://api.github.com/repos/acme/kettle/compare/main...lid', {
    headers: { authorization: 'Bearer read-only-token' },
  });

  const body: unknown = await response.json();

  expect(body).toMatchObject({
    files: [
      { filename: 'docs/note.md', status: 'added' },
      { filename: 'src/kettle/lid.ts', status: 'renamed', previous_filename: 'src/lid.ts' },
    ],
  });
});

test('it counts a moved file once in a pull request', async () => {
  github.tokens.seed({ token: 'read-only-token', user: 'mira' });

  github.repos.seed({
    fullName: 'acme/kettle',
    private: true,
    files: { 'README.md': 'kettle', 'src/lid.ts': 'closed' },
  });

  github.collaborators.seed({ repo: 'acme/kettle', login: 'mira', permission: 'read' });

  github.pulls.seed({
    repo: 'acme/kettle',
    number: 12,
    head: 'lid',
    files: { 'docs/note.md': 'note', 'src/lid.ts': null, 'src/kettle/lid.ts': 'closed' },
  });

  github.intercept(createStubRenameAnswer({ from: 'src/lid.ts', to: 'src/kettle/lid.ts' }));

  const response = await fetch('https://api.github.com/repos/acme/kettle/pulls/12', {
    headers: { authorization: 'Bearer read-only-token' },
  });

  const body: unknown = await response.json();

  expect(body).toMatchObject({ number: 12, changed_files: 2 });
});

test("it keeps the fake's refusal of a request with no token", async () => {
  github.tokens.seed({ token: 'read-only-token', user: 'mira' });

  github.repos.seed({
    fullName: 'acme/kettle',
    private: true,
    files: { 'README.md': 'kettle', 'src/lid.ts': 'closed' },
  });

  github.collaborators.seed({ repo: 'acme/kettle', login: 'mira', permission: 'read' });

  github.pulls.seed({
    repo: 'acme/kettle',
    number: 12,
    head: 'lid',
    files: { 'docs/note.md': 'note', 'src/lid.ts': null, 'src/kettle/lid.ts': 'closed' },
  });

  github.intercept(createStubRenameAnswer({ from: 'src/lid.ts', to: 'src/kettle/lid.ts' }));

  const response = await fetch('https://api.github.com/repos/acme/kettle/compare/main...lid');

  expect(response.status).toBe(404);
});
