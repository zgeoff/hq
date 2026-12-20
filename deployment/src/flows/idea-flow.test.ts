import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { managedRepos } from '../policy/constants.ts';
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
        recipe: 'triage-v2',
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
          fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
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
          fields: { repo: 'example/web', tell: false, designMode: 'agent' },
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
          recipe: 'triage-v2',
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
