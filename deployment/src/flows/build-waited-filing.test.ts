import { expect, test } from 'bun:test';
import { buildWaitedFiling } from './build-waited-filing.ts';

test.each([
  [
    'its body',
    { title: 'Export notes', body: 'Export every note.', fields: { repo: 'example/notes' } },
    'Export every note.',
  ],
  [
    'the body in its fields when it has no other',
    { title: 'Export notes', fields: { repo: 'example/notes', body: 'Export one note.' } },
    'Export one note.',
  ],
  [
    'an empty body when it has none',
    { title: 'Export notes', fields: { repo: 'example/notes' } },
    '',
  ],
])('it files %s, and no body in the fields', (_case, filing, body) => {
  expect(buildWaitedFiling(filing)).toStrictEqual({
    title: 'Export notes',
    body,
    fields: { repo: 'example/notes' },
  });
});
