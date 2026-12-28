import type { StartRequest } from '@boxxy/model';

// A start request of the `review` step on the pull request that `buildMockNoslopResult` reviews.
export function buildMockReviewStart(
  overrides: Readonly<Partial<StartRequest>> = {},
): StartRequest {
  return {
    attemptId: 'attempt-1',
    step: 'review',
    function: null,
    settings: {},
    pluginSettings: null,
    files: {},
    input: {
      pullRequest: { repo: 'acme/kettle', number: 12 },
      head: '2222222222222222222222222222222222222222',
      earlierHead: null,
      fixes: false,
    },
    outcomes: {},
    context: { item: 'item-1', title: 'Boil water at altitude', fields: {} },
    continues: null,
    try: null,
    rerun: null,
    ...overrides,
  };
}
