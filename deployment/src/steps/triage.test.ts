import { expect, test } from 'bun:test';
import type { z } from 'zod';
import { triage } from './triage.ts';

test.each<[string, z.ZodType, unknown]>([
  [
    'accepted with the urgency triage decided',
    triage.outcomes.accepted,
    {
      type: 'bug',
      designMode: 'agent',
      body: 'Saving a note fails for everyone.',
      acceptance: ['A note saves.'],
      waitsFor: [],
      urgent: true,
      friction: [],
    },
  ],
  [
    'accepted recorded before `urgent`',
    triage.outcomes.accepted,
    {
      type: 'bug',
      designMode: 'agent',
      body: 'Saving a note with an empty title stores it with no title.',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [
        {
          type: 'chore',
          key: 'idea/upgrade-the-store/chore',
          filing: { title: 'Upgrade the store', fields: { repo: 'example/notes' } },
        },
      ],
      friction: [],
    },
  ],
  [
    'duplicate',
    triage.outcomes.duplicate,
    { of: 'idea/empty-titles', adds: 'It happens on import too.', friction: [] },
  ],
  [
    'duplicate recorded before `adds`',
    triage.outcomes.duplicate,
    { of: 'idea/empty-titles', friction: [] },
  ],
  [
    'declined',
    triage.outcomes.declined,
    {
      reason: 'A merged pull request already refuses empty titles.',
      pullRequest: { repo: 'example/notes', number: 9 },
      friction: [],
    },
  ],
  [
    'declined with a null pull request',
    triage.outcomes.declined,
    { reason: 'The jobs passed in a newer run.', pullRequest: null, friction: [] },
  ],
  [
    'needs-owner',
    triage.outcomes['needs-owner'],
    {
      question: 'Should an empty title be refused, or replaced with the first line of the body?',
      friction: [],
    },
  ],
  [
    'split',
    triage.outcomes.split,
    {
      parts: [
        { title: 'Refuse empty titles', body: 'Saving refuses an empty title.', repo: null },
        { title: 'Show the title limit', body: 'The editor shows the limit.', repo: 'example/web' },
      ],
      friction: [{ target: 'the issue body', change: 'Split the two asks into two issues.' }],
    },
  ],
])('it parses a sample of %s as it is', (_outcome, schema, sample) => {
  expect(schema.parse(sample)).toStrictEqual(sample);
});

test.each<[string, z.ZodType, unknown, readonly (string | number)[]]>([
  [
    'accepted as an item type that does not build',
    triage.outcomes.accepted,
    {
      type: 'rollout',
      designMode: 'agent',
      body: 'Bump the store in every repo.',
      acceptance: [],
      waitsFor: [],
      friction: [],
    },
    ['type'],
  ],
  [
    'accepted with an unknown design mode',
    triage.outcomes.accepted,
    {
      type: 'chore',
      designMode: 'later',
      body: 'Bump the store.',
      acceptance: [],
      waitsFor: [],
      friction: [],
    },
    ['designMode'],
  ],
  ['duplicate with no item it repeats', triage.outcomes.duplicate, { friction: [] }, ['of']],
  [
    'declined with its pull request left out',
    triage.outcomes.declined,
    { reason: 'Already done.', friction: [] },
    ['pullRequest'],
  ],
  ['needs-owner with no question', triage.outcomes['needs-owner'], { friction: [] }, ['question']],
  [
    'split with a part that has no body',
    triage.outcomes.split,
    { parts: [{ title: 'Refuse empty titles', repo: null }], friction: [] },
    ['parts', 0, 'body'],
  ],
])('it refuses %s', (_case, schema, value, path) => {
  expect(schema.safeParse(value).error?.issues).toPartiallyContain({ path });
});
