import type { Operation } from '@impz/client';

interface OperationAnswer {
  readonly status: number;
  readonly body: unknown;
}

// What impd's RPC answers about work on an imp that ended with this error.
export function buildFailedOperationAnswer(
  kind: string,
  error: NonNullable<Operation['error']>,
): OperationAnswer {
  const operation = {
    id: 'op-1',
    kind,
    impID: 'imp-1',
    parentID: null,
    principal: null,
    retryKey: null,
    state: 'failed',
    currentStep: null,
    steps: [],
    result: null,
    error,
    cancelRequested: false,
    revision: 1,
    createdAt: new Date('2026-12-30T08:00:00.000Z'),
    startedAt: new Date('2026-12-30T08:00:01.000Z'),
    endedAt: new Date('2026-12-30T08:00:02.000Z'),
  } satisfies Operation;

  return {
    status: 200,
    body: {
      json: operation,

      // the RPC names each field that holds a date
      meta: [
        ['date', 'createdAt'],
        ['date', 'startedAt'],
        ['date', 'endedAt'],
      ],
    },
  };
}
