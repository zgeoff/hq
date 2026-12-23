// A review result as `noslop review --json` prints it, at noslop's result version 8.
export function buildMockNoslopResult(overrides: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({
    version: 8,
    reviewID: 'review-1',
    repo: 'acme/kettle',
    pullRequest: { owner: 'acme', repo: 'kettle', number: 12 },
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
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
    ...overrides,
  });
}
