import { expect, test } from 'bun:test';
import { buildWorkflowStatusMessage } from './build-workflow-status-message.ts';

test('it builds a failing push row of the invented repo, keyed by its ID', () => {
  const message = buildWorkflowStatusMessage();

  expect({
    type: message.type,
    key: message.key,
    repository: message.value.repository,
    state: message.value.state,
    failingSince: message.value.failing_since,
    operation: message.headers.operation,
  }).toStrictEqual({
    type: 'github_workflow_status',
    key: '["github:workflow_status:902:push:.github/workflows/main.yml"]',
    repository: 'wren/kite',
    state: 'failing',
    failingSince: '2026-10-04T09:09:00Z',
    operation: 'insert',
  });
});

test('it builds a passing row with no start of failure', () => {
  const message = buildWorkflowStatusMessage({ state: 'passing', operation: 'update' });

  expect({
    state: message.value.state,
    failingSince: message.value.failing_since,
    operation: message.headers.operation,
  }).toStrictEqual({ state: 'passing', failingSince: null, operation: 'update' });
});
