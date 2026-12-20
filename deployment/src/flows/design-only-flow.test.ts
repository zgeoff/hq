import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildAttendedDesigned, buildAttendedItem } from '../test-utils/build-attended-item.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { attendedPlanMessage } from './constants.ts';
import { designOnlyFlow } from './design-only-flow.ts';

test.each([
  ['design', 'plan-v3'],
  ['investigation', 'investigation-v3'],
])('it starts the design step of a %s item on the %s recipe', async (type, recipe) => {
  const item = {
    key: `idea/note-sync/${type}`,
    type,
    title: 'Sync notes between devices',
    body: 'Notes written on one device should reach the others.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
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
      body: 'Notes written on one device should reach the others.',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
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
    body: 'Notes written on one device should reach the others.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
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

test('it asks for an attended design session with the plan prompt filled in for the item', async () => {
  const attendedItem = buildAttendedItem('design');

  const evaluation = await evaluate({
    flow: designOnlyFlow,
    item: attendedItem,
    history: buildHistory(designOnlyFlow),
  });

  expect({ intents: evaluation.intents, awaits: evaluation.awaits }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'design-session',
        report: 'designWanted',
        value: {
          item: 'idea/empty-titles/design',
          title: 'Refuse empty note titles',
          repo: 'example/notes',
          prompt: expect.stringContaining('"item": "idea/empty-titles/design"'),
          reply: 'attendedDesign',
        },
      },
    ],
    awaits: ['attendedDesign'],
  });

  expect(JSON.stringify(evaluation.intents)).not.toContain('{{ input }}');
});

test('it files the parts and follow-ups of an attended design, reports them, and ends designed', async () => {
  const attendedItem = buildAttendedItem('design');
  const sentDesign = buildAttendedDesigned(false);

  const history = await loadHistoryWithSenders(designOnlyFlow, attendedItem, [
    { name: 'attendedDesign', value: sentDesign, by: 'lead-agent' },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item: attendedItem, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toMatchObject([
    {
      key: 'idea/empty-titles/design/part/title-check',
      filing: {
        type: 'designed-feature',
        fields: { repo: 'example/notes', waitsFor: [] },
      },
    },
    {
      key: 'idea/empty-titles/design/part/title-error',
      filing: {
        type: 'designed-feature',
        fields: {
          repo: 'zgeoff/impz',
          waitsFor: [
            { type: 'designed-feature', key: 'idea/empty-titles/design/part/title-check' },
          ],
        },
      },
    },
    {
      key: 'idea/empty-titles/design/design/follow-up-1',
      filing: { type: 'idea', fields: { repo: 'example/notes' } },
    },
  ]);

  const suggestions = {
    location: null,
    parts: sentDesign.parts,
    followUps: sentDesign.followUps,
  };

  expect(evaluation.intents).toContainEqual({
    kind: 'report',
    key: 'follow-ups',
    report: 'followUps',
    value: suggestions,
  });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'designed',
    value: { text: sentDesign.text, ...suggestions },
  });
});

test('it ends an attended design item dropped, with the reason, and files nothing', async () => {
  const attendedItem = buildAttendedItem('design');

  const history = await loadHistoryWithSenders(designOnlyFlow, attendedItem, [
    {
      name: 'attendedDesign',
      value: { outcome: 'dropped', reason: 'No longer needed.' },
      by: 'owner',
    },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item: attendedItem, history });

  expect({
    filed: evaluation.intents.filter((intent) => intent.kind === 'file'),
    verdict: evaluation.verdict,
  }).toStrictEqual({
    filed: [],
    verdict: { kind: 'end', reason: 'dropped', value: { reason: 'No longer needed.' } },
  });
});

test.each([
  ['blocks', { blocks: ['item'], blockedBy: [] }],
  ['is blocked by', { blocks: [], blockedBy: ['item'] }],
])('it refuses an attended design with a part that %s the item, and says why', (_, links) => {
  const sentDesign = buildAttendedDesigned(false);

  const parsed = attendedPlanMessage.safeParse({
    ...sentDesign,
    parts: [
      {
        key: 'title-check',
        title: 'Check the title in the store',
        body: '## Design\n\nThe store refuses an empty title.',
        acceptance: ['The store refuses an empty title.'],
        repo: null,
        ...links,
      },
    ],
  });

  expect(
    parsed.error?.issues.map((issue) => ({ path: issue.path, message: issue.message })),
  ).toStrictEqual([
    {
      path: ['parts', 0],
      message:
        'a part of an item that only designs links no item: drop "item" from its blocks and blockedBy',
    },
  ]);
});

test('it ends an attended design dropped when the drop carries a leftover part that links the item', async () => {
  const attendedItem = buildAttendedItem('design');

  const history = await loadHistoryWithSenders(designOnlyFlow, attendedItem, [
    {
      name: 'attendedDesign',
      value: {
        outcome: 'dropped',
        reason: 'No longer needed.',
        parts: buildAttendedDesigned().parts,
      },
      by: 'owner',
    },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item: attendedItem, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'dropped',
    value: { reason: 'No longer needed.' },
  });
});

test('it skips an attended design from a caller that is neither the owner nor his lead agent', async () => {
  const attendedItem = buildAttendedItem('design');

  const history = await loadHistoryWithSenders(designOnlyFlow, attendedItem, [
    { name: 'attendedDesign', value: buildAttendedDesigned(false), by: 'builder' },
  ]);

  const evaluation = await evaluate({ flow: designOnlyFlow, item: attendedItem, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: { kind: 'waiting' },
    awaits: ['attendedDesign'],
  });
});
