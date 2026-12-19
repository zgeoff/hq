import { expect, test } from 'bun:test';
import { buildWorkflowStatusMessage } from '../test-utils/build-workflow-status-message.ts';
import { findFailingPayload } from './find-failing-payload.ts';
import { createWorkflowTable } from './workflow-table.ts';

function setupTest() {
  return {
    readPayload: (options: Parameters<typeof buildWorkflowStatusMessage>[0], repos: string[]) => {
      const table = createWorkflowTable();
      const message = buildWorkflowStatusMessage(options);

      table.apply(message);

      return findFailingPayload(table.findRow(message.key), repos);
    },
  };
}

test('it builds the payload of a failing row of a listed repo', () => {
  const ctx = setupTest();

  expect(ctx.readPayload({ runID: 50_103_693_619, runAttempt: 2 }, ['wren/kite'])).toStrictEqual({
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 2,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436a4c8d8436a4c8d8436a4c8d8436a4c8',
    lastPassingSHA: 'f8d09579bf8d09579bf8d09579bf8d09579bf8d0',
    failingSince: '2026-10-04T09:09:00Z',
  });
});

test('it keeps a null last passing commit', () => {
  const ctx = setupTest();

  expect(ctx.readPayload({ lastPassingSHA: null }, ['wren/kite'])?.lastPassingSHA).toBeNull();
});

test.each([
  ['a passing row', { state: 'passing' }, ['wren/kite']],
  ['a repo outside the list', {}, ['wren/kettle']],
  ['a repo that only starts like a listed one', {}, ['wren/kit']],
  ['a repo that only ends like a listed one', {}, ['en/kite']],
  ['an empty list', {}, []],
])('it builds nothing for %s', (_name, options, repos) => {
  const ctx = setupTest();

  expect(ctx.readPayload(options, repos)).toBeNull();
});

test('it builds nothing for a row that is gone', () => {
  expect(findFailingPayload(undefined, ['wren/kite'])).toBeNull();
});
