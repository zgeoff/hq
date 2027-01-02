import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { managedRepos } from '../policy/constants.ts';
import { loadHistoryWithItemEnds } from '../test-utils/load-history-with-item-ends.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { ideaFlow } from './idea-flow.ts';

test('it starts triage with the idea as it was filed and the repos boxxy manages', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const evaluation = await evaluate({ flow: ideaFlow, item, history: buildHistory(ideaFlow) });

  expect(evaluation).toStrictEqual({
    intents: [
      {
        kind: 'start',
        key: 'triage/1',
        step: 'triage',
        recipe: 'triage-v4',
        state: 'wanted',
        input: {
          repo: 'example/notes',
          managedRepos,
          title: 'Refuse empty note titles',
          body: 'Saving a note with an empty title stores it with no title.',
          designMode: 'agent',
          answer: null,
        },
        continues: null,
        fields: {},
      },
    ],
    verdict: { kind: 'waiting' },
    reads: ['triage/1'],
    awaits: [],
    faults: [],
  });
});

test('it files a bug keyed from the idea when triage accepts it as a bug, and ends', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: true, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'accepted', {
    type: 'bug',
    designMode: 'agent',
    body: 'Saving a note with an empty title stores it with no title.',
    acceptance: ['A note with an empty title is refused with a message that says why.'],
    waitsFor: [],
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'idea/empty-titles/bug',
        filing: {
          key: 'idea/empty-titles/bug',
          type: 'bug',
          title: 'Refuse empty note titles',
          body: 'Saving a note with an empty title stores it with no title.',
          fields: {
            repo: 'example/notes',
            tell: true,
            designMode: 'agent',
            acceptance: ['A note with an empty title is refused with a message that says why.'],
            waitsFor: [],
            rollout: null,
            urgent: false,
            endsUnresolved: false,
          },
        },
      },
    ],
    verdict: { kind: 'end', reason: 'accepted' },
    reads: ['triage/1', 'idea/empty-titles/bug'],
    awaits: [],
    faults: [],
  });
});

test('it files each part of a split as an idea in the repo the part names, and ends', async () => {
  const item = {
    key: 'idea/titles',
    type: 'idea',
    title: 'Note titles',
    body: 'Refuse empty titles, and show the limit in the editor.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'split', {
    parts: [
      { title: 'Refuse empty titles', body: 'Saving refuses an empty title.', repo: null },
      { title: 'Show the title limit', body: 'The editor shows the limit.', repo: 'example/web' },
    ],
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'idea/titles/part-1',
        filing: {
          key: 'idea/titles/part-1',
          type: 'idea',
          title: 'Refuse empty titles',
          body: 'Saving refuses an empty title.',
          fields: {
            repo: 'example/notes',
            tell: false,
            designMode: 'agent',
            urgent: false,
            endsUnresolved: false,
          },
        },
      },
      {
        kind: 'file',
        key: 'idea/titles/part-2',
        filing: {
          key: 'idea/titles/part-2',
          type: 'idea',
          title: 'Show the title limit',
          body: 'The editor shows the limit.',
          fields: {
            repo: 'example/web',
            tell: false,
            designMode: 'agent',
            urgent: false,
            endsUnresolved: false,
          },
        },
      },
    ],
    verdict: { kind: 'end', reason: 'split' },
  });
});

test('it ends a duplicate with the item it repeats and what it adds, and files nothing', async () => {
  const item = {
    key: 'idea/empty-titles-again',
    type: 'idea',
    title: 'Empty titles',
    body: 'A note can be saved with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'duplicate', {
    of: 'idea/empty-titles',
    adds: 'It happens on import too.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'duplicate',
      value: { of: 'idea/empty-titles', adds: 'It happens on import too.' },
    },
  });
});

test('it ends a declined idea with the reason and the pull request, and files nothing', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'declined', {
    reason: 'A merged pull request already refuses empty titles.',
    pullRequest: { repo: 'example/notes', number: 9 },
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'declined',
      value: {
        reason: 'A merged pull request already refuses empty titles.',
        pullRequest: { repo: 'example/notes', number: 9 },
      },
    },
  });
});

test('it sends the question and waits for an answer when triage needs the owner', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'needs-owner', {
    question: 'Should an empty title be refused, or replaced with the first line of the body?',
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'question/1',
        report: 'question',
        value: {
          question:
            'Should an empty title be refused, or replaced with the first line of the body?',
          reply: 'answer',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: ['answer'],
  });
});

test.each([
  ['the owner', 'owner'],
  ['his lead agent', 'lead-agent'],
])(
  "it runs triage again under the next key with an answer from %s, continuing triage's session",
  async (_case, by) => {
    const item = {
      key: 'idea/empty-titles',
      type: 'idea',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
    };

    const sent = await loadHistoryWithSenders(ideaFlow, item, [
      { name: 'answer', value: { answer: 'Refuse it, and say why.' }, by },
    ]);

    const history = sent.done('triage', 'triage/1', 'needs-owner', {
      question: 'Should an empty title be refused, or replaced with the first line of the body?',
      friction: [],
    });

    const evaluation = await evaluate({ flow: ideaFlow, item, history });

    expect({ intents: evaluation.intents, faults: evaluation.faults }).toStrictEqual({
      intents: [
        {
          kind: 'start',
          key: 'triage/2',
          step: 'triage',
          recipe: 'triage-v4',
          state: 'wanted',
          input: {
            repo: 'example/notes',
            managedRepos,
            title: 'Refuse empty note titles',
            body: 'Saving a note with an empty title stores it with no title.',
            designMode: 'agent',
            answer: 'Refuse it, and say why.',
          },
          continues: 'triage/1',
          fields: {},
        },
        {
          kind: 'report',
          key: 'question/1',
          report: 'question',
          value: {
            question:
              'Should an empty title be refused, or replaced with the first line of the body?',
            reply: 'answer',
          },
        },
      ],
      faults: [],
    });
  },
);

test('it skips an answer from a caller that is neither the owner nor his lead agent', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const sent = await loadHistoryWithSenders(ideaFlow, item, [
    { name: 'answer', value: { answer: 'Replace it with the first line.' }, by: 'builder' },
  ]);

  const history = sent.done('triage', 'triage/1', 'needs-owner', {
    question: 'Should an empty title be refused, or replaced with the first line of the body?',
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'question/1',
        report: 'question',
        value: {
          question:
            'Should an empty title be refused, or replaced with the first line of the body?',
          reply: 'answer',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: ['answer'],
  });
});

test('it ends a declined idea with a null pull request when no pull request does the work', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'declined', {
    reason: 'The failed jobs passed in a newer run.',
    pullRequest: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'declined',
    value: { reason: 'The failed jobs passed in a newer run.', pullRequest: null },
  });
});

test.each([
  ["keeps the idea's urgency when triage decides none", true, undefined, true],
  ["takes triage's urgency over an urgent idea's", true, false, false],
  ["takes triage's urgency over a calm idea's", false, true, true],
])('it %s', async (_case, ideaUrgent, triageUrgent, filedUrgent) => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent', urgent: ideaUrgent },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'accepted', {
    type: 'bug',
    designMode: 'agent',
    body: 'Saving a note with an empty title stores it with no title.',
    acceptance: ['A note with an empty title is refused.'],
    waitsFor: [],
    urgent: triageUrgent,
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'idea/empty-titles/bug',
        filing: {
          key: 'idea/empty-titles/bug',
          type: 'bug',
          title: 'Refuse empty note titles',
          body: 'Saving a note with an empty title stores it with no title.',
          fields: {
            repo: 'example/notes',
            tell: false,
            designMode: 'agent',
            acceptance: ['A note with an empty title is refused.'],
            waitsFor: [],
            rollout: null,
            urgent: filedUrgent,
            endsUnresolved: false,
          },
        },
      },
    ],
    verdict: { kind: 'end', reason: 'accepted' },
  });
});

test('it hands endsUnresolved to the bug it files, and does not end while that bug is open', async () => {
  const item = {
    key: 'idea/red-notes',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'accepted', {
    type: 'bug',
    designMode: 'agent',
    body: 'A test reads the real clock.',
    acceptance: ['Main passes.'],
    waitsFor: [],
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'idea/red-notes/bug',
        filing: {
          key: 'idea/red-notes/bug',
          type: 'bug',
          title: 'Main is failing in example/notes',
          body: 'A test reads the real clock.',
          fields: {
            repo: 'example/notes',
            tell: false,
            designMode: 'agent',
            acceptance: ['Main passes.'],
            waitsFor: [],
            rollout: null,
            urgent: true,
            endsUnresolved: true,
          },
        },
      },
    ],
    verdict: { kind: 'waiting' },
  });
});

test('it ends accepted once the bug of an idea that ends unresolved has ended', async () => {
  const item = {
    key: 'idea/red-notes',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const history = buildHistory(ideaFlow)
    .done('triage', 'triage/1', 'accepted', {
      type: 'bug',
      designMode: 'agent',
      body: 'A test reads the real clock.',
      acceptance: ['Main passes.'],
      waitsFor: [],
      friction: [],
    })
    .filedItemEnded('idea/red-notes/bug', 'unresolved');

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({ kind: 'end', reason: 'accepted' });
});

test('it files every part of a split that ends unresolved with both fields, and waits', async () => {
  const item = {
    key: 'idea/red-notes',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const history = buildHistory(ideaFlow).done('triage', 'triage/1', 'split', {
    parts: [
      { title: 'Fix the client', body: 'The client fails.', repo: 'example/web' },
      { title: 'Pin the client', body: 'Pin the last good one.', repo: null },
    ],
    friction: [],
  });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'idea/red-notes/part-1',
        filing: {
          key: 'idea/red-notes/part-1',
          type: 'idea',
          title: 'Fix the client',
          body: 'The client fails.',
          fields: {
            repo: 'example/web',
            tell: false,
            designMode: 'agent',
            urgent: true,
            endsUnresolved: true,
          },
        },
      },
      {
        kind: 'file',
        key: 'idea/red-notes/part-2',
        filing: {
          key: 'idea/red-notes/part-2',
          type: 'idea',
          title: 'Pin the client',
          body: 'Pin the last good one.',
          fields: {
            repo: 'example/notes',
            tell: false,
            designMode: 'agent',
            urgent: true,
            endsUnresolved: true,
          },
        },
      },
    ],
    verdict: { kind: 'waiting' },
  });
});

test.each([
  ['keeps waiting while one part is open', ['idea/red-notes/part-1'], { kind: 'waiting' as const }],
  [
    'ends split once every part has ended',
    ['idea/red-notes/part-1', 'idea/red-notes/part-2'],
    { kind: 'end' as const, reason: 'split' },
  ],
])('it %s of a split that ends unresolved', async (_case, endedKeys, verdict) => {
  const item = {
    key: 'idea/red-notes',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const parts = [
    { title: 'Fix the client', body: 'The client fails.', repo: 'example/web' },
    { title: 'Pin the client', body: 'Pin the last good one.', repo: null },
  ];

  const sent = await loadHistoryWithItemEnds(
    ideaFlow,
    item,
    endedKeys.map((key) => ({ key, reason: 'accepted', value: null })),
  );

  const history = sent.done('triage', 'triage/1', 'split', { parts, friction: [] });

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation.verdict).toStrictEqual(verdict);
});

test('it ends a red-main idea as unresolved when triage has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const history = buildHistory(ideaFlow)
    .failed('triage', 'triage/1', 'timed-out')
    .failed('triage', 'triage/1', 'timed-out');

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: { cause: 'budget used up: triage/1' },
    },
    awaits: [],
  });
});

test('it holds a plain idea when triage has no attempts left', async () => {
  const item = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes' },
  };

  const history = buildHistory(ideaFlow)
    .failed('triage', 'triage/1', 'timed-out')
    .failed('triage', 'triage/1', 'timed-out');

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'hold',
    reason: 'attempts used up',
    key: 'triage/1',
  });
});

test('it ends a red-main idea as unresolved when a person cancels its triage', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'idea',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', urgent: true, endsUnresolved: true },
  };

  const history = buildHistory(ideaFlow).cancelled('triage', 'triage/1');

  const evaluation = await evaluate({ flow: ideaFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'unresolved',
    value: { cause: 'run cancelled: triage/1' },
  });
});
