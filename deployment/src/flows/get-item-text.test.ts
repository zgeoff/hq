import { expect, test } from 'bun:test';
import { getItemText } from './get-item-text.ts';

test.each([
  ['its body', { body: 'Export every note.', fields: {} }, 'Export every note.'],
  [
    'its body over one in its fields',
    { body: 'Export every note.', fields: { body: 'Export one note.' } },
    'Export every note.',
  ],
  [
    'the body in its fields when it has no other',
    { body: '', fields: { body: 'Export one note.' } },
    'Export one note.',
  ],
  ['nothing when it has no body at all', { body: '', fields: {} }, ''],
])("it reads an item's text as %s", (_case, parts, expected) => {
  expect(getItemText({ key: 'note-export', type: 'chore', title: 'Export notes', ...parts })).toBe(
    expected,
  );
});
