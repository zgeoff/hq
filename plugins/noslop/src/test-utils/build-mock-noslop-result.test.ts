import { expect, test } from 'bun:test';
import { buildMockNoslopResult } from './build-mock-noslop-result.ts';

test('it builds a result whose overrides replace its own fields', () => {
  const text = buildMockNoslopResult({ head: '3333333333333333333333333333333333333333' });

  expect(JSON.parse(text)).toStrictEqual({
    version: 8,
    reviewID: 'review-1',
    repo: 'acme/kettle',
    pullRequest: { owner: 'acme', repo: 'kettle', number: 12 },
    base: '1111111111111111111111111111111111111111',
    head: '3333333333333333333333333333333333333333',
    title: 'Boil water at the altitude the kettle reports',
    depth: 'standard',
    special: null,
    riskClasses: [],
    lenses: ['correctness'],
    calls: [],
    findings: [],
    dropped: [],
    failedCalls: [],
    notReviewed: [],
    notReviewedByLens: [],
    configHash: 'config-hash-1',
    startedAt: '2026-11-02T09:00:00.000Z',
    endedAt: '2026-11-02T09:04:00.000Z',
  });
});
