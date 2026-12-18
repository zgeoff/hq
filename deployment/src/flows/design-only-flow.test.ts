import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { designOnlyFlow } from './design-only-flow.ts';

test.each([
  ['design', 'plan-v2'],
  ['investigation', 'investigation-v2'],
])('it starts the design step of a %s item on the %s recipe', async (type, recipe) => {
  const item = {
    key: `idea/note-sync/${type}`,
    type,
    title: 'Sync notes between devices',
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      body: 'Notes written on one device should reach the others.',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const evaluation = await evaluate({
    flow: designOnlyFlow,
    item,
    history: buildHistory(designOnlyFlow),
  });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'design',
      step: 'design',
      recipe,
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Sync notes between devices',
        body: 'Notes written on one device should reach the others.',
        acceptance: [],
      },
      continues: null,
      fields: {},
    },
  ]);
});

test.each([
  ['design', 'plan'],
  ['investigation', 'investigation'],
] as const)(
  'it ends a %s item with its design text and follow-ups, reports them, and files none',
  async (type, handle) => {
    const item = {
      key: `idea/note-sync/${type}`,
      type,
      title: 'Sync notes between devices',
      body: '',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
        body: 'Notes written on one device should reach the others.',
        acceptance: [],
        waitsFor: [],
        rollout: null,
      },
    };

    const history = buildHistory(designOnlyFlow).done(handle, 'design', 'designed', {
      text: '# Note sync\n\nSync through the server, last write wins.',
      location: null,
      acceptance: [],
      risks: [],
      parts: [
        {
          key: 'sync-api',
          title: 'Add the sync endpoint',
          body: '## Design\n\nOne endpoint takes a device and its changes.',
          acceptance: ['A device can send its changes.'],
          blocks: [],
          blockedBy: [],
        },
      ],
      followUps: [{ title: 'Time the sync', body: 'Measure a full sync.', repo: null }],
      friction: [],
    });

    const evaluation = await evaluate({ flow: designOnlyFlow, item, history });

    expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
      intents: [
        {
          kind: 'report',
          key: 'follow-ups',
          report: 'followUps',
          value: {
            location: null,
            parts: [
              {
                key: 'sync-api',
                title: 'Add the sync endpoint',
                body: '## Design\n\nOne endpoint takes a device and its changes.',
                acceptance: ['A device can send its changes.'],
                blocks: [],
                blockedBy: [],
              },
            ],
            followUps: [{ title: 'Time the sync', body: 'Measure a full sync.', repo: null }],
          },
        },
      ],
      verdict: {
        kind: 'end',
        reason: 'designed',
        value: {
          text: '# Note sync\n\nSync through the server, last write wins.',
          location: null,
          parts: [
            {
              key: 'sync-api',
              title: 'Add the sync endpoint',
              body: '## Design\n\nOne endpoint takes a device and its changes.',
              acceptance: ['A device can send its changes.'],
              blocks: [],
              blockedBy: [],
            },
          ],
          followUps: [{ title: 'Time the sync', body: 'Measure a full sync.', repo: null }],
        },
      },
    });
  },
);

test('it holds the item when the design ends blocked', async () => {
  const item = {
    key: 'idea/note-sync/design',
    type: 'design',
    title: 'Sync notes between devices',
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      body: 'Notes written on one device should reach the others.',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(designOnlyFlow).done('plan', 'design', 'blocked', {
    reason: 'The owner has to pick a sync service.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: designOnlyFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'hold',
    reason: 'design blocked',
    key: 'design',
  });
});

test('it ends an attended design item with the design the owner sent, and reports its location', async () => {
  const item = {
    key: 'idea/note-sync/design',
    type: 'design',
    title: 'Sync notes between devices',
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'attended',
      body: 'Notes written on one device should reach the others.',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = await loadHistoryWithSenders(designOnlyFlow, item, [
    {
      name: 'designed',
      value: { location: 'docs/design/note-sync.md', acceptance: ['Notes reach every device.'] },
      by: 'lead-agent',
    },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'design-wanted',
        report: 'designWanted',
        value: {
          title: 'Sync notes between devices',
          repo: 'example/notes',
          body: 'Notes written on one device should reach the others.',
          acceptance: [],
          reply: 'designed',
        },
      },
      {
        kind: 'report',
        key: 'follow-ups',
        report: 'followUps',
        value: { location: 'docs/design/note-sync.md', parts: [], followUps: [] },
      },
    ],
    verdict: {
      kind: 'end',
      reason: 'designed',
      value: { location: 'docs/design/note-sync.md', acceptance: ['Notes reach every device.'] },
    },
  });
});

test('it skips a design from a caller that is neither the owner nor his lead agent', async () => {
  const item = {
    key: 'idea/note-sync/design',
    type: 'design',
    title: 'Sync notes between devices',
    body: '',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'attended',
      body: 'Notes written on one device should reach the others.',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = await loadHistoryWithSenders(designOnlyFlow, item, [
    {
      name: 'designed',
      value: { location: 'docs/design/note-sync.md', acceptance: [] },
      by: 'builder',
    },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: { kind: 'waiting' },
    awaits: ['designed'],
  });
});
