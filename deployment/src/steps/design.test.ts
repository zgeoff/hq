import { expect, test } from 'bun:test';
import type { z } from 'zod';
import { design } from './design.ts';

test.each<[string, z.ZodType, unknown]>([
  [
    'designed',
    design.outcomes.designed,
    {
      text: '# Refuse empty titles\n\nSaving checks the title before it writes.',
      location: 'docs/design/titles.md',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      risks: ['A title of only spaces counts as empty.'],
      parts: [
        {
          key: 'editor-hint',
          title: 'Show the title rule in the editor',
          body: 'The editor says a title is required.',
          acceptance: ['The editor marks the title field as required.'],
          blocks: [],
          blockedBy: ['item'],
        },
      ],
      followUps: [
        { title: 'Trim titles on import', body: 'The importer keeps spaces.', repo: null },
      ],
      friction: [],
    },
  ],
  [
    'blocked',
    design.outcomes.blocked,
    { reason: 'The design needs a choice of store.', friction: [] },
  ],
  [
    'abandoned',
    design.outcomes.abandoned,
    { reason: 'The session ended before the design was written.', friction: [] },
  ],
])('it parses a sample of %s as it is', (_outcome, schema, sample) => {
  expect(schema.parse(sample)).toStrictEqual(sample);
});

interface LinkedParts {
  readonly scaffold: Record<string, unknown>;
  readonly alerts: Record<string, unknown>;
}

function setupTest() {
  const linked: LinkedParts = {
    scaffold: {
      key: 'scaffold',
      title: 'Add the alerts scaffold',
      body: 'The scaffold both the item and the alerts part build on.',
      acceptance: [],
      blocks: ['item', 'alerts'],
      blockedBy: [],
    },
    alerts: {
      key: 'alerts',
      title: 'Send an alert for an empty title',
      body: 'An alert goes out when a note is refused.',
      acceptance: [],
      blocks: [],
      blockedBy: ['scaffold'],
    },
  };

  return {
    buildDesigned: (edit: (parts: LinkedParts) => readonly unknown[]): unknown => ({
      text: '# Refuse empty titles',
      location: null,
      acceptance: [],
      risks: [],
      parts: edit(linked),
      followUps: [],
      friction: [],
    }),
  };
}

test.each([null, undefined, 'zgeoff/impz', 'ZGeoff/Impz'])(
  'it parses a part whose repo is %s',
  (repo) => {
    const ctx = setupTest();
    const sample = ctx.buildDesigned((linked) => [{ ...linked.scaffold, blocks: ['item'], repo }]);

    expect(design.outcomes.designed.safeParse(sample).success).toBe(true);
  },
);

test('it parses parts that link to each other and to the item with no loop', () => {
  const ctx = setupTest();
  const sample = ctx.buildDesigned((linked) => [linked.scaffold, linked.alerts]);
  const parsed: unknown = design.outcomes.designed.safeParse(sample).data;

  expect(parsed).toStrictEqual(sample);
});

test.each<[string, (parts: LinkedParts) => readonly unknown[], readonly (string | number)[]]>([
  [
    'a part whose key starts with a hyphen',
    (linked) => [linked.scaffold, { ...linked.alerts, key: '-alerts' }],
    ['parts', 1, 'key'],
  ],
  [
    'a part whose key is the one that names the item',
    (linked) => [linked.scaffold, { ...linked.alerts, key: 'item' }],
    ['parts', 1, 'key'],
  ],
  [
    'two parts that share a key',
    (linked) => [linked.scaffold, { ...linked.alerts, key: 'scaffold' }],
    ['parts', 1, 'key'],
  ],
  [
    'a part that waits on a key no part has',
    (linked) => [linked.scaffold, { ...linked.alerts, blockedBy: ['scaffold', 'store'] }],
    ['parts', 1, 'blockedBy', 1],
  ],
  [
    'a part that blocks a key no part has',
    (linked) => [{ ...linked.scaffold, blocks: ['item', 'alert'] }, linked.alerts],
    ['parts', 0, 'blocks', 1],
  ],
  [
    'two parts that wait on each other',
    (linked) => [{ ...linked.scaffold, blockedBy: ['alerts'] }, linked.alerts],
    ['parts'],
  ],
  [
    'a part that both blocks and waits on the item',
    (linked) => [{ ...linked.scaffold, blockedBy: ['item'] }, linked.alerts],
    ['parts'],
  ],
  [
    'a part that names a repo boxxy does not manage',
    (linked) => [linked.scaffold, { ...linked.alerts, repo: 'someone/else' }],
    ['parts', 1, 'repo'],
  ],
  [
    'a part that waits on itself',
    (linked) => [linked.scaffold, { ...linked.alerts, blockedBy: ['scaffold', 'alerts'] }],
    ['parts'],
  ],
])('it refuses designed with %s', (_case, edit, path) => {
  const ctx = setupTest();
  const result = design.outcomes.designed.safeParse(ctx.buildDesigned(edit));

  expect(result.error?.issues).toPartiallyContain({ path });
});

test.each<[string, z.ZodType, unknown, readonly string[]]>([
  ['blocked with no reason', design.outcomes.blocked, { friction: [] }, ['reason']],
  [
    'abandoned with a reason that is not text',
    design.outcomes.abandoned,
    { reason: 3, friction: [] },
    ['reason'],
  ],
])('it refuses %s', (_case, schema, value, path) => {
  expect(schema.safeParse(value).error?.issues).toPartiallyContain({ path });
});
