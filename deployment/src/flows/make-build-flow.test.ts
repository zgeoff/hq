import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildChoreFlow } from './build-chore-flow.ts';
import { buildDesignedFeatureFlow } from './build-designed-feature-flow.ts';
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
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      body: 'Export every note as a markdown file.',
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
    body: '',
    fields: {
      repo: 'example/notes',
      tell: true,
      designMode: 'agent',
      body: 'Export every note as a markdown file.',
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

test('it holds an item whose build names a pull request in another repo', async () => {
  const item = {
    key: 'idea/note-export/chore',
    type: 'chore',
    title: 'Export notes',
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      body: 'Export every note as a markdown file.',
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
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      body: 'Move to the new store.',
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
      },
      continues: null,
      fields: {},
    },
  ]);
});
