import { expect, test } from 'bun:test';
import { pickClearAction } from './pick-clear-action.ts';

test.each([
  {
    case: 'a fresh item',
    entries: [],
    wanted: [{ state: 'wanted', returned: null }],
    action: 'close',
  },
  {
    case: 'an item with a run going',
    entries: [],
    wanted: [{ state: 'going', returned: null }],
    action: 'tell',
  },
  {
    case: 'an item with a run used up',
    entries: [],
    wanted: [{ state: 'used-up', returned: null }],
    action: 'tell',
  },
  {
    case: 'an item whose run a worker returned at a usage limit',
    entries: [],
    wanted: [{ state: 'wanted', returned: 'not-now' }],
    action: 'tell',
  },
  {
    case: 'an item with a settled attempt',
    entries: [{ kind: 'attempt' }],
    wanted: [{ state: 'wanted', returned: null }],
    action: 'tell',
  },
  {
    case: 'an item with a settled attempt that waits on the owner',
    entries: [{ kind: 'attempt' }, { kind: 'message', name: 'unblock' }],
    wanted: [],
    action: 'tell',
  },
  {
    case: 'an item already told',
    entries: [
      { kind: 'attempt' },
      { kind: 'message', name: 'alertCleared', by: 'service:alert-feed' },
    ],
    wanted: [],
    action: 'none',
  },
  {
    case: 'an item that only another caller told',
    entries: [
      { kind: 'attempt' },
      { kind: 'message', name: 'alertCleared', by: 'service:somebody' },
    ],
    wanted: [],
    action: 'tell',
  },
])('it picks $action for $case', (row) => {
  expect(pickClearAction({ entries: row.entries, wanted: row.wanted })).toBe(row.action);
});
