import { expect, test } from 'bun:test';
import { buildWorkflowStatusMessage } from '../test-utils/build-workflow-status-message.ts';
import { createWorkflowTable } from './workflow-table.ts';

test('it keeps the row of an insert and replaces it on an update', () => {
  const table = createWorkflowTable();
  const inserted = table.apply(buildWorkflowStatusMessage({ runID: 1 }));
  const updated = table.apply(buildWorkflowStatusMessage({ runID: 2, operation: 'update' }));

  expect({
    inserted,
    updated,
    runID: table.findRow('["github:workflow_status:902:push:.github/workflows/main.yml"]')?.run_id,
  }).toStrictEqual({
    inserted: {
      kind: 'changed',
      key: '["github:workflow_status:902:push:.github/workflows/main.yml"]',
    },
    updated: {
      kind: 'changed',
      key: '["github:workflow_status:902:push:.github/workflows/main.yml"]',
    },
    runID: 2,
  });
});

test('it drops the row of a delete', () => {
  const table = createWorkflowTable();

  table.apply(buildWorkflowStatusMessage());

  table.apply({
    ...buildWorkflowStatusMessage(),
    value: undefined,
    headers: { operation: 'delete' },
  });

  expect(table.collect()).toStrictEqual([]);
});

test('it ignores a message of another table', () => {
  const table = createWorkflowTable();

  const applied = table.apply({
    type: 'link',
    key: '["a","b"]',
    value: { anything: true },
    headers: { operation: 'insert' },
  });

  expect({ applied, keys: table.collect() }).toStrictEqual({
    applied: { kind: 'ignored' },
    keys: [],
  });
});

test.each([
  ['an event the table has no name for', { columns: { event: 'workflow_dispatch' } }],
  ['a state the table has no name for', { columns: { state: 'cancelled' } }],
  ['a run ID that is text', { columns: { run_id: 'fifty' } }],
  ['a failing row with no start of failure', { failingSince: null }],
])('it rejects a row with %s, and forgets the older row of its key', (_name, options) => {
  const table = createWorkflowTable();

  table.apply(buildWorkflowStatusMessage({ runID: 1 }));

  const applied = table.apply(buildWorkflowStatusMessage({ ...options, operation: 'update' }));

  expect({ applied, keys: table.collect() }).toStrictEqual({
    applied: {
      kind: 'rejected',
      key: '["github:workflow_status:902:push:.github/workflows/main.yml"]',
    },
    keys: [],
  });
});

test.each([
  ['text', 'a row'],
  [
    'an object with no type',
    { key: '["github:workflow_status:902:push:.github/workflows/main.yml"]' },
  ],
  ['a message of this table with no key', { type: 'github_workflow_status', value: {} }],
])('it rejects %s with no key to name', (_name, message) => {
  const table = createWorkflowTable();

  expect(table.apply(message)).toStrictEqual({ kind: 'rejected', key: null });
});
