import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildChoreFlow } from '../flows/build-chore-flow.ts';
import { buildSentBackRounds } from './build-sent-back-rounds.ts';

test('it builds rounds that carry the chore flow to the build after the last one', async () => {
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

  const history = buildSentBackRounds(buildHistory(buildChoreFlow), [1, 2]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      continues: 'build/2',
      fields: {},
      input: {
        acceptance: ['An export writes one file per note.'],
        body: 'Export every note as a markdown file.',
        design: null,
        findings: ['Escape the titles, round 2.'],
        notes: [],
        branch: 'boxxy/idea__note-export__chore',
        timeLimitMinutes: 60,
        repo: 'example/notes',
        title: 'Export notes',
      },
      key: 'build/3',
      kind: 'start',
      recipe: 'build-chore-v2',
      state: 'wanted',
      step: 'build',
    },
  ]);
});
