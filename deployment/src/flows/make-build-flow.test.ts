import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildSentBackRounds } from '../test-utils/build-sent-back-rounds.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { buildBugFlow } from './build-bug-flow.ts';
import { buildChoreFlow } from './build-chore-flow.ts';
import { buildDesignedFeatureFlow } from './build-designed-feature-flow.ts';
import { buildFeatureFlow } from './build-feature-flow.ts';
import { buildHillclimbFlow } from './build-hillclimb-flow.ts';
import { buildImprovementFlow } from './build-improvement-flow.ts';
import { buildPerfFlow } from './build-perf-flow.ts';
import { buildRefactorFlow } from './build-refactor-flow.ts';

test.each([
  ['designed-feature', buildDesignedFeatureFlow],
  ['improvement', buildImprovementFlow],
  ['chore', buildChoreFlow],
  ['refactor', buildRefactorFlow],
  ['perf', buildPerfFlow],
  ['hillclimb', buildHillclimbFlow],
])('it starts the first build of a %s item on its own build recipe', async (type, flow) => {
  const item = {
    key: `idea/note-export/${type}`,
    type,
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const evaluation = await evaluate({ flow, item, history: buildHistory(flow) });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: `build-${type}-v2`,
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Export notes',
        body: 'Export every note as a markdown file.',
        acceptance: ['An export writes one file per note.'],
        design: null,
        findings: [],
        notes: [],
        branch: `boxxy/idea__note-export__${type}`,
        timeLimitMinutes: 60,
      },
      continues: null,
      fields: {},
    },
  ]);
});

test.each([
  ['designed-feature', buildDesignedFeatureFlow],
  ['improvement', buildImprovementFlow],
  ['chore', buildChoreFlow],
  ['refactor', buildRefactorFlow],
  ['perf', buildPerfFlow],
  ['hillclimb', buildHillclimbFlow],
])('it carries a %s item from filed to merged', async (type, flow) => {
  const item = {
    key: `idea/note-export/${type}`,
    type,
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: true,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(flow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'ddd4444ddd4444ddd4444ddd4444ddd4444ddd44',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'ddd4444ddd4444ddd4444ddd4444ddd4444ddd44' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/ddd4444ddd4444ddd4444ddd4444ddd4444ddd44',
      'listed',
      {
        head: 'ddd4444ddd4444ddd4444ddd4444ddd4444ddd44',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/ddd4444ddd4444ddd4444ddd4444ddd4444ddd44/1', 'merged', {
      commit: 'e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a',
    });

  const evaluation = await evaluate({ flow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'landed',
        report: 'landed',
        value: {
          pullRequest: { repo: 'example/notes', number: 31 },
          commit: 'e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a',
        },
      },
    ],
    verdict: { kind: 'end', reason: 'merged' },
  });
});

test('it wants a build that timed out again on the same branch', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: { repo: 'example/notes', acceptance: [] },
  };

  const history = buildHistory(buildChoreFlow).failed('build', 'build/1', 'timed-out');

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-chore-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Export notes',
        body: 'Export every note as a markdown file.',
        acceptance: [],
        design: null,
        findings: [],
        notes: [],
        branch: 'boxxy/idea__note-export__chore',
        timeLimitMinutes: 60,
      },
      continues: null,
      fields: {},
    },
  ]);
});

test('it wants a build that stopped at its time limit again on the same branch', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: { repo: 'example/notes', acceptance: [] },
  };

  const history = buildHistory(buildChoreFlow).done('build', 'build/1', 'abandoned', {
    reason: 'The export works, and its docs are left.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-chore-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Export notes',
        body: 'Export every note as a markdown file.',
        acceptance: [],
        design: null,
        findings: [],
        notes: [],
        branch: 'boxxy/idea__note-export__chore',
        timeLimitMinutes: 60,
      },
      continues: null,
      fields: {},
    },
  ]);
});

test('it ends a merged item with what its last build says the request got wrong', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Speed up the export, which reads each note twice.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildChoreFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      changedFromRequest: 'The export writes one file, so I left the split out.',
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      changedFromRequest:
        'The export reads each note once. The slow part was the sort, so I fixed that.',
      friction: [],
    })
    .done('review', 'review/2', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2/2', 'merged', {
      commit: 'e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a',
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'merged',
      value: {
        changedFromRequest:
          'The export reads each note once. The slow part was the sort, so I fixed that.',
      },
    },
  });
});

test('it holds an item whose build names a pull request in another repo', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildChoreFlow).done('build', 'build/1', 'built', {
    pullRequest: { repo: 'example/billing', number: 31 },
    head: 'ddd4444ddd4444ddd4444ddd4444ddd4444ddd44',
    evidence: [],
    openItems: [],
    unusual: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: { kind: 'hold', reason: 'build named a pull request in another repo', key: 'build/1' },
  });
});

test('it tells the first build of a rollout child, in its notes, which rollout filed it', async () => {
  const item = {
    key: 'rollout/store-upgrade/example/notes',
    type: 'chore',
    title: 'Upgrade the store',
    body: 'Move to the new store.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['The repo runs on the new store.'],
      waitsFor: [],
      rollout: 'rollout/store-upgrade',
    },
  };

  const evaluation = await evaluate({
    flow: buildChoreFlow,
    item,
    history: buildHistory(buildChoreFlow),
  });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-chore-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
        design: null,
        findings: [],
        notes: ['This item is one repo of the rollout rollout/store-upgrade.'],
        branch: 'boxxy/rollout__store-upgrade__example__notes',
        timeLimitMinutes: 60,
      },
      continues: null,
      fields: {},
    },
  ]);
});

test.each<[string, 'repair' | 'stale', { cause: 'conflict'; failed: string[] } | { head: string }]>(
  [
    ['the merge asks for a repair', 'repair', { cause: 'conflict', failed: [] }],
    [
      'the head moved before the merge',
      'stale',
      { head: 'fffffffffffffffffffffffffffffffffffffff1' },
    ],
  ],
)('it only re-checks a reviewed item after %s', async (_case, outcome, value) => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildChoreFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/1', outcome, value)
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: null,
        fields: {},
        input: {
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          fixes: true,
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'review/2',
        kind: 'start',
        recipe: 'review-noslop-v2',
        state: 'wanted',
        step: 'review',
      },
      {
        continues: null,
        fields: {},
        input: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        kind: 'start',
        recipe: 'changed-paths-v1',
        state: 'wanted',
        step: 'changed-paths',
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it gives the changes the owner asked for at a go-ahead a review', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        decision: 'changes',
        findings: ['Keep the readme short.'],
      },
      by: 'owner',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['README.md'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: null,
        fields: {},
        input: {
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          fixes: false,
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'review/2',
        kind: 'start',
        recipe: 'review-noslop-v2',
        state: 'wanted',
        step: 'review',
      },
      {
        continues: null,
        fields: {},
        input: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        kind: 'start',
        recipe: 'changed-paths-v1',
        state: 'wanted',
        step: 'changed-paths',
      },
      {
        key: 'go-ahead/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        kind: 'report',
        report: 'goAheadNeeded',
        value: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          paths: ['README.md'],
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'goAhead',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it asks the owner for a ruling on the findings still open when review runs out of rounds', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildSentBackRounds(buildHistory(buildChoreFlow), [1, 2, 3, 4]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['ruling'],
    intents: [
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test.each([
  [
    'from a caller that is neither the owner nor his lead agent',
    'builder',
    31,
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
  ],
  ['for another pull request', 'owner', 32, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4'],
  ['for another head', 'lead-agent', 31, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'],
])('it skips a ruling %s', async (_case, by, number, head) => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number },
        head,
        decision: 'stop',
        findings: [],
      },
      by,
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['ruling'],
    intents: [
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it ends the item stopped when the ruling says stop', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'stop',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'end',
      reason: 'stopped',
    },
  });
});

test('it sends the findings of a ruling to the builder, and gives its changes a review', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'changes',
        findings: ['Escape every title in one place.'],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]).done('build', 'build/5', 'built', {
    pullRequest: { repo: 'example/notes', number: 31 },
    head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5',
    evidence: [],
    openItems: [],
    unusual: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: null,
        fields: {},
        input: {
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          fixes: false,
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'review/5',
        kind: 'start',
        recipe: 'review-noslop-v2',
        state: 'wanted',
        step: 'review',
      },
      {
        continues: null,
        fields: {},
        input: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5',
        kind: 'start',
        recipe: 'changed-paths-v1',
        state: 'wanted',
        step: 'changed-paths',
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it takes as many rounds as the rulings of the owner pay for', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(
    buildChoreFlow,
    item,
    ['04', '08', '12', '16'].map((round) => ({
      name: 'ruling' as const,
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: round.replace(/^0/u, '').padStart(40, 'a'),
        decision: 'changes' as const,
        findings: ['Escape every title in one place.'],
      },
      by: 'owner',
    })),
  );

  const history = buildSentBackRounds(
    sent,
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  );

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: 'build/16',
        fields: {},
        input: {
          acceptance: ['An export writes one file per note.'],
          body: 'Export every note as a markdown file.',
          design: null,
          findings: ['Escape every title in one place.'],
          notes: [],
          branch: 'boxxy/idea__note-export__chore',
          timeLimitMinutes: 60,
          repo: 'example/notes',
          title: 'Export notes',
        },
        key: 'build/17',
        kind: 'start',
        recipe: 'build-chore-v2',
        state: 'wanted',
        step: 'build',
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa8/2',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 8.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa8',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa12/3',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 12.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa12',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa16/4',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 16.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa16',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it re-checks the open findings under a new key when the ruling says merge', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: null,
        fields: {},
        input: {
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          fixes: true,
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'review/4/ruling-1',
        kind: 'start',
        recipe: 'review-noslop-v2',
        state: 'wanted',
        step: 'review',
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it merges once the re-check a ruling asked for passes, and gates on noslop', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]).done(
    'review',
    'review/4/ruling-1',
    'passed',
    { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4' },
  );

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: [],
    intents: [
      {
        continues: null,
        fields: {},
        input: {
          checks: ['noslop'],
          heads: [
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          ],
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
        },
        key: 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/4/ruling-1',
        kind: 'start',
        recipe: 'merge-squash-v1',
        state: 'wanted',
        step: 'merge',
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it asks again when the re-check a ruling asked for still finds something', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]).done(
    'review',
    'review/4/ruling-1',
    'changes-requested',
    {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
      findings: ['The title finding is still open.'],
    },
  );

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['ruling'],
    intents: [
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/2',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['The title finding is still open.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test.each<
  [string, 'repair' | 'stale', { cause: 'conflict'; failed: string[] } | { head: string }, string]
>([
  [
    'repair',
    'repair',
    { cause: 'conflict', failed: [] },
    'The pull request conflicts with its base branch. Rebase, fix the conflict, then push.',
  ],
  [
    'stale',
    'stale',
    { head: 'fffffffffffffffffffffffffffffffffffffff1' },
    "The pull request's head moved to fffffffffffffffffffffffffffffffffffffff1 before the merge. Check the head, then push.",
  ],
])('it asks for a ruling when the %s rounds run out', async (cause, outcome, value, finding) => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = [1, 2, 3, 4].reduce((built, round) => {
    const head = String(round).padStart(40, 'a');

    return built
      .done('build', `build/${round}`, 'built', {
        pullRequest: { repo: 'example/notes', number: 31 },
        head,
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', `review/${round}`, 'passed', { head })
      .done('changedPaths', `changed-paths/example/notes/31/${head}`, 'listed', {
        head,
        paths: ['src/export.ts'],
        truncated: false,
      })
      .done('merge', `merge/${head}/${round}`, outcome, value);
  }, buildHistory(buildChoreFlow));

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        report: 'rulingNeeded',
        value: {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          cause,
          findings: [finding],
          reply: 'ruling',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: ['ruling'],
  });
});

test('it asks for the go-ahead again after a ruling to merge a head the go-ahead sent back', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        decision: 'changes',
        findings: ['Keep the readme short.'],
      },
      by: 'owner',
    },
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  // the build pushes nothing new, so each round reads the same head and the same answer
  const history = [2, 3, 4]
    .reduce(
      (built, round) =>
        built
          .done('build', `build/${round}`, 'built', {
            pullRequest: { repo: 'example/notes', number: 31 },
            head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
            evidence: [],
            openItems: [],
            unusual: null,
            friction: [],
          })
          .done('review', `review/${round}`, 'passed', {
            head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          }),
      sent
        .done('build', 'build/1', 'built', {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          evidence: [],
          openItems: [],
          unusual: null,
          friction: [],
        })
        .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
        .done(
          'changedPaths',
          'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          'listed',
          {
            head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
            paths: ['README.md'],
            truncated: false,
          },
        ),
    )
    .done('review', 'review/4/ruling-1', 'passed', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['goAhead'],
    intents: [
      {
        key: 'go-ahead/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        kind: 'report',
        report: 'goAheadNeeded',
        value: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          paths: ['README.md'],
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'goAhead',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'owner',
          findings: ['Keep the readme short.'],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'go-ahead/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/ruling-1',
        kind: 'report',
        report: 'goAheadNeeded',
        value: {
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          paths: ['README.md'],
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'goAhead',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it asks again when the merge after a ruling ends stale once more', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = [1, 2, 3, 4]
    .reduce((built, round) => {
      const head = String(round).padStart(40, 'a');

      return built
        .done('build', `build/${round}`, 'built', {
          pullRequest: { repo: 'example/notes', number: 31 },
          head,
          evidence: [],
          openItems: [],
          unusual: null,
          friction: [],
        })
        .done('review', `review/${round}`, 'passed', { head })
        .done('changedPaths', `changed-paths/example/notes/31/${head}`, 'listed', {
          head,
          paths: ['src/export.ts'],
          truncated: false,
        })
        .done('merge', `merge/${head}/${round}`, 'stale', {
          head: 'fffffffffffffffffffffffffffffffffffffff1',
        });
    }, sent)
    .done('review', 'review/4/ruling-1', 'passed', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
    })
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/4/ruling-1', 'stale', {
      head: 'fffffffffffffffffffffffffffffffffffffff1',
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['ruling'],
    intents: [
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'stale',
          findings: [
            "The pull request's head moved to fffffffffffffffffffffffffffffffffffffff1 before the merge. Check the head, then push.",
          ],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
      {
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/2',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'stale',
          findings: [
            "The pull request's head moved to fffffffffffffffffffffffffffffffffffffff1 before the merge. Check the head, then push.",
          ],
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          pullRequest: {
            number: 31,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it holds on the re-check a ruling asked for, with a retry, once its attempts run out', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4])
    .done('review', 'review/4/ruling-1', 'failed', { reason: 'noslop exited 1' })
    .done('review', 'review/4/ruling-1', 'failed', { reason: 'noslop exited 1' });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'start',
        key: 'review/4/ruling-1',
        step: 'review',
        recipe: 'review-noslop-v2',
        state: 'used-up',
        input: {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          fixes: true,
        },
        continues: null,
        fields: {},
      },
      {
        kind: 'report',
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        report: 'rulingNeeded',
        value: {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          reply: 'ruling',
        },
      },
    ],
    verdict: { kind: 'hold', reason: 'attempts used up', key: 'review/4/ruling-1' },
    awaits: [],
  });
});

test('it keeps the findings of another head out of a ruling ask', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildChoreFlow, item, [
    {
      name: 'ruling',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = buildSentBackRounds(sent, [1, 2, 3, 4]).done(
    'review',
    'review/4/ruling-1',
    'changes-requested',
    {
      head: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      findings: ['The newer commit drops the header row.'],
    },
  );

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/1',
        report: 'rulingNeeded',
        value: {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          cause: 'review',
          findings: ['Escape the titles, round 4.'],
          reply: 'ruling',
        },
      },
      {
        kind: 'report',
        key: 'ruling/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4/2',
        report: 'rulingNeeded',
        value: {
          pullRequest: { repo: 'example/notes', number: 31 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4',
          cause: 'review',
          findings: [
            'Escape the titles, round 4.',
            "The pull request's head moved to bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb, and the re-check read that commit. Send changes to have the builder check it.",
          ],
          reply: 'ruling',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: ['ruling'],
  });
});

test('it gives another pull request from a repair round a review of its own', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: 'Export every note as a markdown file.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['An export writes one file per note.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildChoreFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/1', 'repair', {
      cause: 'conflict',
      failed: [],
    })
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 32 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'start',
        key: 'review/2',
        step: 'review',
        recipe: 'review-noslop-v2',
        state: 'wanted',
        input: {
          pullRequest: { repo: 'example/notes', number: 32 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
          earlierHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
          fixes: false,
        },
        continues: null,
        fields: {},
      },
      {
        kind: 'start',
        key: 'changed-paths/example/notes/32/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        step: 'changed-paths',
        recipe: 'changed-paths-v1',
        state: 'wanted',
        input: {
          pullRequest: { repo: 'example/notes', number: 32 },
          head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        },
        continues: null,
        fields: {},
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: [],
  });
});

test.each([
  ['bug', buildBugFlow],
  ['feature', buildFeatureFlow],
  ['designed-feature', buildDesignedFeatureFlow],
  ['improvement', buildImprovementFlow],
  ['chore', buildChoreFlow],
  ['refactor', buildRefactorFlow],
  ['perf', buildPerfFlow],
  ['hillclimb', buildHillclimbFlow],
])('it lets a %s build receive only the messages a build reads', (_type, flow) => {
  expect(Object.keys(flow.receives ?? {})).toStrictEqual([
    'attendedDesign',
    'designed',
    'goAhead',
    'ruling',
    'unblock',
  ]);
});
