import type { Fact } from '@boxxy/model';

type FactOfEachType = { [Type in Fact['type']]: Extract<Fact, { type: Type }> };

const itemEnvelope = {
  item: 'kettle-41',
  at: '2026-11-11T04:00:00.000Z',
  version: 'v-7f3a',
  try: false,
} as const;

const versionEnvelope = { ...itemEnvelope, item: null } as const;
const run = { itemType: 'feature', flow: 'build', step: 'build', key: 'build-1' } as const;
const attempt = { ...run, attemptId: 'att-0193', attempt: 1 } as const;

// One valid fact of every boxxy fact type, keyed by type, so a new fact type in boxxy's model fails
// the typecheck here until a test maps it.
export function buildMockFactOfEachType(): FactOfEachType {
  return {
    'item.filed': {
      ...itemEnvelope,
      sequence: 1,
      type: 'item.filed',
      itemType: 'feature',
      flow: 'build',
      filedBy: { by: 'person', who: 'owner' },
      runsOn: 'live',
      copyOf: null,
    },
    'item.edited': { ...itemEnvelope, sequence: 2, type: 'item.edited', changed: ['title'] },
    'item.held': { ...itemEnvelope, sequence: 3, type: 'item.held', reason: 'spent', key: null },
    'item.ended': { ...itemEnvelope, sequence: 4, type: 'item.ended', reason: 'done', value: null },
    'run.wanted': { ...itemEnvelope, sequence: 5, type: 'run.wanted', run, trigger: 1, reads: [] },
    'run.cancelled': { ...itemEnvelope, sequence: 6, type: 'run.cancelled', run, by: 'person' },
    'attempt.claimed': {
      ...itemEnvelope,
      sequence: 7,
      type: 'attempt.claimed',
      attempt,
      with: {
        recipe: 'build',
        recipeHash: 'r-55c1',
        worker: 'agent',
        function: null,
        inputs: {},
        input: null,
      },
      seats: [],
      pool: 'builds',
    },
    'attempt.returned': {
      ...itemEnvelope,
      sequence: 8,
      type: 'attempt.returned',
      attempt,
      reason: 'lost',
      detail: null,
      usage: null,
    },
    'attempt.started': {
      ...itemEnvelope,
      sequence: 9,
      type: 'attempt.started',
      attempt,
      recorded: {},
    },
    'attempt.settled': {
      ...itemEnvelope,
      sequence: 10,
      type: 'attempt.settled',
      attempt,
      how: { kind: 'done', outcome: 'built' },
      value: null,
      usage: { kind: 'unavailable' },
      touched: [],
    },
    'report.sent': {
      ...itemEnvelope,
      sequence: 11,
      type: 'report.sent',
      key: 'build-1',
      report: 'status',
      value: null,
      reporter: 'github',
    },
    'message.received': {
      ...itemEnvelope,
      sequence: 12,
      type: 'message.received',
      name: 'approve',
      by: 'owner',
      value: null,
    },
    'run.retried': {
      ...itemEnvelope,
      sequence: 13,
      type: 'run.retried',
      key: 'build-1',
      by: 'owner',
    },
    'decision.recorded': {
      ...itemEnvelope,
      sequence: 14,
      type: 'decision.recorded',
      attempt,
      pool: 'builds',
      waiting: 2,
      sortKey: [1],
    },
    'version.loaded': {
      ...versionEnvelope,
      sequence: 15,
      type: 'version.loaded',
      commit: null,
      loadedAs: 'live',
      recipes: {},
    },
    'draft.put': {
      ...versionEnvelope,
      sequence: 16,
      type: 'draft.put',
      owner: 'owner',
      expiresAt: '2026-11-12T04:00:00.000Z',
    },
    'draft.expired': { ...versionEnvelope, sequence: 17, type: 'draft.expired' },
    'call.refused': {
      ...itemEnvelope,
      sequence: 18,
      type: 'call.refused',
      name: 'item.send',
      caller: null,
      target: {},
      reason: 'the caller may not send messages',
    },
  };
}
