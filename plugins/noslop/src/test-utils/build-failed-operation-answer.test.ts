import { expect, onTestFinished, test } from 'bun:test';
import { startTestImpd } from '@impz/testing';
import { buildFailedOperationAnswer } from './build-failed-operation-answer.ts';

test("it answers impz's client with a whole operation that failed", async () => {
  const impd = await startTestImpd();

  onTestFinished(impd.stop);

  impd.fail(
    'operations/wait',
    buildFailedOperationAnswer('imp.create', {
      code: 'DISK_FULL',
      message: 'The disk has no room.',
    }),
  );

  const operation = await impd.client.operations.wait({ id: 'op-1' });

  expect(operation).toStrictEqual({
    id: 'op-1',
    kind: 'imp.create',
    impID: 'imp-1',
    parentID: null,
    principal: null,
    retryKey: null,
    state: 'failed',
    currentStep: null,
    steps: [],
    result: null,
    error: { code: 'DISK_FULL', message: 'The disk has no room.' },
    cancelRequested: false,
    revision: 1,
    createdAt: new Date('2026-12-30T08:00:00.000Z'),
    startedAt: new Date('2026-12-30T08:00:01.000Z'),
    endedAt: new Date('2026-12-30T08:00:02.000Z'),
  });
});
