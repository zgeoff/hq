import { expect, test } from 'bun:test';
import { buildInput } from './build-input.ts';

test('it reads an item stored without the field as one that may wait for the owner', () => {
  const stored = { repo: 'example/notes', acceptance: ['An export writes one file per note.'] };

  expect(buildInput.parse(stored).endsUnresolved).toBe(false);
});
