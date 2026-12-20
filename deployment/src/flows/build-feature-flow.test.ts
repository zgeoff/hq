import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildFeatureFlow } from './build-feature-flow.ts';

test('it designs a feature first, and starts no build until the design ends', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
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
    flow: buildFeatureFlow,
    item,
    history: buildHistory(buildFeatureFlow),
  });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'design',
      step: 'design',
      recipe: 'design-v3',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Tag notes',
        body: 'Let a person tag a note and list the notes with a tag.',
        acceptance: [],
      },
      continues: null,
      fields: {},
    },
  ]);
});

test("it builds a feature from its design's text and acceptance, and files its follow-ups as ideas", async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'designed', {
    text: '# Note tags\n\nStore tags in their own table.',
    location: null,
    acceptance: ['A person can list the notes with a tag.'],
    risks: [],
    parts: [],
    followUps: [{ title: 'Tag colours', body: 'Let a tag have a colour.', repo: 'example/web' }],
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-feature-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Tag notes',
        body: 'Let a person tag a note and list the notes with a tag.',
        acceptance: ['A person can list the notes with a tag.'],
        design: '# Note tags\n\nStore tags in their own table.',
        findings: [],
        notes: [],
      },
      continues: null,
      fields: {},
    },
    {
      kind: 'file',
      key: 'idea/note-tags/feature/design/follow-up-1',
      filing: {
        key: 'idea/note-tags/feature/design/follow-up-1',
        type: 'idea',
        title: 'Tag colours',
        body: 'Let a tag have a colour.',
        fields: { repo: 'example/web' },
      },
    },
  ]);
});

test('it files each part of the design ready to build, and waits for each part the feature waits on', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'designed', {
    text: '# Note tags\n\nStore tags in their own table.',
    location: null,
    acceptance: ['A person can list the notes with a tag.'],
    risks: [],
    parts: [
      {
        key: 'tag-table',
        title: 'Add the tag table',
        body: '## Design\n\nOne row per note and tag.',
        acceptance: ['The store keeps a note with its tags.'],
        blocks: ['item', 'tag-search'],
        blockedBy: [],
      },
      {
        key: 'tag-search',
        title: 'Search by tag',
        body: '## Design\n\nThe search box reads `tag:`.',
        acceptance: ['A search for tag:work lists the work notes.'],
        blocks: [],
        blockedBy: [],
      },
    ],
    followUps: [],
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'file',
      key: 'idea/note-tags/feature/part/tag-table',
      filing: {
        key: 'idea/note-tags/feature/part/tag-table',
        type: 'designed-feature',
        title: 'Add the tag table',
        body: '## Design\n\nOne row per note and tag.',
        fields: {
          repo: 'example/notes',
          tell: false,
          designMode: 'agent',
          acceptance: ['The store keeps a note with its tags.'],
          waitsFor: [],
          rollout: null,
        },
      },
    },
    {
      kind: 'file',
      key: 'idea/note-tags/feature/part/tag-search',
      filing: {
        key: 'idea/note-tags/feature/part/tag-search',
        type: 'designed-feature',
        title: 'Search by tag',
        body: '## Design\n\nThe search box reads `tag:`.',
        fields: {
          repo: 'example/notes',
          tell: false,
          designMode: 'agent',
          acceptance: ['A search for tag:work lists the work notes.'],
          waitsFor: [
            {
              type: 'designed-feature',
              key: 'idea/note-tags/feature/part/tag-table',
              filing: {
                title: 'Add the tag table',
                body: '## Design\n\nOne row per note and tag.',
                fields: {
                  repo: 'example/notes',
                  tell: false,
                  designMode: 'agent',
                  acceptance: ['The store keeps a note with its tags.'],
                  waitsFor: [],
                  rollout: null,
                },
              },
            },
          ],
          rollout: null,
        },
      },
    },
  ]);
});

test('it builds the feature once each part it waits on has ended', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow)
    .done('design', 'design', 'designed', {
      text: '# Note tags\n\nStore tags in their own table.',
      location: null,
      acceptance: ['A person can list the notes with a tag.'],
      risks: [],
      parts: [
        {
          key: 'tag-table',
          title: 'Add the tag table',
          body: '## Design\n\nOne row per note and tag.',
          acceptance: ['The store keeps a note with its tags.'],
          blocks: ['item'],
          blockedBy: [],
        },
      ],
      followUps: [],
      friction: [],
    })
    .filedItemEnded('idea/note-tags/feature/part/tag-table', 'merged');

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'start')).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-feature-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Tag notes',
        body: 'Let a person tag a note and list the notes with a tag.',
        acceptance: ['A person can list the notes with a tag.'],
        design: '# Note tags\n\nStore tags in their own table.',
        findings: [],
        notes: [],
      },
      continues: null,
      fields: {},
    },
  ]);
});

test('it holds a feature whose design ends blocked', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'blocked', {
    reason: 'The owner has to pick where tags live.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'hold',
    reason: 'design blocked',
    key: 'design',
  });
});

test('it carries a feature from its design to merged', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow)
    .done('design', 'design', 'designed', {
      text: '# Note tags\n\nStore tags in their own table.',
      location: null,
      acceptance: ['A person can list the notes with a tag.'],
      risks: [],
      parts: [],
      followUps: [],
      friction: [],
    })
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 20 },
      head: 'ccc3333ccc3333ccc3333ccc3333ccc3333ccc33',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'ccc3333ccc3333ccc3333ccc3333ccc3333ccc33' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/20/ccc3333ccc3333ccc3333ccc3333ccc3333ccc33',
      'listed',
      {
        head: 'ccc3333ccc3333ccc3333ccc3333ccc3333ccc33',
        paths: ['src/tags.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/ccc3333ccc3333ccc3333ccc3333ccc3333ccc33/1', 'merged', {
      commit: 'a1b2c3da1b2c3da1b2c3da1b2c3da1b2c3da1b2c',
    });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: { kind: 'end', reason: 'merged' },
  });
});

test('it files a part that waits on the feature with a filing that binds to the feature', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'designed', {
    text: '# Note tags\n\nStore tags in their own table.',
    location: null,
    acceptance: ['A person can list the notes with a tag.'],
    risks: [],
    parts: [
      {
        key: 'tag-colours',
        title: 'Colour the tags',
        body: '## Design\n\nEach tag keeps a colour.',
        acceptance: ['A tag shows its colour.'],
        blocks: [],
        blockedBy: ['item'],
      },
    ],
    followUps: [],
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toStrictEqual([
    {
      kind: 'file',
      key: 'idea/note-tags/feature/part/tag-colours',
      filing: {
        key: 'idea/note-tags/feature/part/tag-colours',
        type: 'designed-feature',
        title: 'Colour the tags',
        body: '## Design\n\nEach tag keeps a colour.',
        fields: {
          repo: 'example/notes',
          tell: false,
          designMode: 'agent',
          acceptance: ['A tag shows its colour.'],
          waitsFor: [
            {
              type: 'feature',
              key: 'idea/note-tags/feature',
              filing: {
                title: 'Tag notes',
                body: 'Let a person tag a note and list the notes with a tag.',
                fields: {
                  repo: 'example/notes',
                  tell: false,
                  designMode: 'agent',
                  acceptance: [],
                  waitsFor: [],
                  rollout: null,
                },
              },
            },
          ],
          rollout: null,
        },
      },
    },
  ]);
});

test("it builds a feature keyed like a build step once its part with the round's number ends", async () => {
  const item = {
    key: 'build',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow)
    .done('design', 'design', 'designed', {
      text: '# Note tags',
      location: null,
      acceptance: ['A person can tag a note.'],
      risks: [],
      parts: [
        {
          key: '1',
          title: 'Add the tag table',
          body: '## Design\n\nOne row per note and tag.',
          acceptance: ['The store keeps a note with its tags.'],
          blocks: ['item'],
          blockedBy: [],
        },
      ],
      followUps: [],
      friction: [],
    })
    .filedItemEnded('build/part/1', 'merged');

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect({
    faults: evaluation.faults,
    starts: evaluation.intents.filter((intent) => intent.kind === 'start'),
  }).toStrictEqual({
    faults: [],
    starts: [
      {
        kind: 'start',
        key: 'build/1',
        step: 'build',
        recipe: 'build-feature-v2',
        state: 'wanted',
        input: {
          repo: 'example/notes',
          title: 'Tag notes',
          body: 'Let a person tag a note.',
          acceptance: ['A person can tag a note.'],
          design: '# Note tags',
          findings: [],
          notes: [],
        },
        continues: null,
        fields: {},
      },
    ],
  });
});

test('it files an agent design part in the repo the part names', async () => {
  const item = {
    key: 'idea/note-tags/feature',
    type: 'feature',
    title: 'Tag notes',
    body: 'Let a person tag a note and list the notes with a tag.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'designed', {
    text: '# Note tags',
    location: null,
    acceptance: [],
    risks: [],
    parts: [
      {
        key: 'tag-ui',
        title: 'Show tags',
        body: '## Design\n\nShow the tags.',
        acceptance: ['Tags show.'],
        blocks: [],
        blockedBy: [],
        repo: 'zgeoff/pepys',
      },
    ],
    followUps: [],
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toMatchObject([
    { key: 'idea/note-tags/feature/part/tag-ui', filing: { fields: { repo: 'zgeoff/pepys' } } },
  ]);
});
