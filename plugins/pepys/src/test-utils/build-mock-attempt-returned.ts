import type { AttemptReturned } from '@boxxy/model';

export function buildMockAttemptReturned(
  overrides: Partial<AttemptReturned> = {},
): AttemptReturned {
  return {
    sequence: 9,
    type: 'attempt.returned',
    item: 'kettle-41',
    at: '2026-11-11T05:00:00.000Z',
    version: 'v-7f3a',
    try: false,
    attempt: {
      itemType: 'feature',
      flow: 'build',
      step: 'build',
      key: 'build-1',
      attemptId: 'att-0192',
      attempt: 1,
    },
    reason: 'not-now',
    detail: 'usage limit: resets 5pm',
    usage: { kind: 'unavailable' },
    ...overrides,
  };
}
