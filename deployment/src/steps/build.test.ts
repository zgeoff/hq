import { expect, test } from 'bun:test';
import { z } from 'zod';
import { build } from './build.ts';

test.each<[string, z.ZodType, unknown]>([
  [
    'built',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      evidence: [
        {
          criterion: 'An empty title is refused.',
          kind: 'test',
          ref: 'src/save-note.test.ts: it refuses a note with an empty title',
          observed: 'The test passed.',
          commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
        },
        {
          criterion: 'A build recorded before `observed` still parses.',
          kind: 'check',
          ref: 'ci / e2e',
          commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
        },
      ],
      openItems: [
        { title: 'Trim titles on import', body: 'The importer keeps trailing spaces.', repo: null },
      ],
      unusual: null,
      friction: [],
    },
  ],
  [
    'blocked',
    build.outcomes.blocked,
    {
      cause: 'refused-action',
      reason: 'The push to the branch was refused.',
      friction: [{ target: 'the push hook', change: 'Name the job that failed.' }],
    },
  ],
  [
    'abandoned',
    build.outcomes.abandoned,
    { reason: 'The branch could not be checked out.', friction: [] },
  ],
])('it parses a sample of %s as it is', (_outcome, schema, sample) => {
  expect(schema.parse(sample)).toStrictEqual(sample);
});

test.each<[string, z.ZodType, unknown, readonly (string | number)[]]>([
  [
    'built with evidence of an unknown kind',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      evidence: [
        {
          criterion: 'Titles are trimmed.',
          kind: 'vibe',
          ref: 'none',
          commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
        },
      ],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['evidence', 0, 'kind'],
  ],
  [
    'built with a pull request number that is not a whole number',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12.5 },
      head: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['pullRequest', 'number'],
  ],
  [
    'built with a short head',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'bd672b7',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['head'],
  ],
  [
    'built with an uppercase head',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['head'],
  ],
  [
    'built with a head of 41 characters',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['head'],
  ],
  [
    'built with evidence at a short commit',
    build.outcomes.built,
    {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      evidence: [
        {
          criterion: 'An empty title is refused.',
          kind: 'test',
          ref: 'src/save-note.test.ts: it refuses a note with an empty title',
          commit: 'a1b2c3d',
        },
      ],
      openItems: [],
      unusual: null,
      friction: [],
    },
    ['evidence', 0, 'commit'],
  ],
  [
    'blocked with an unknown cause',
    build.outcomes.blocked,
    { cause: 'tired', reason: 'The session ran long.', friction: [] },
    ['cause'],
  ],
  [
    'abandoned with no friction',
    build.outcomes.abandoned,
    { reason: 'The clone failed.' },
    ['friction'],
  ],
])('it refuses %s', (_case, schema, value, path) => {
  expect(schema.safeParse(value).error?.issues).toPartiallyContain({ path });
});

test('it writes the built head and evidence commit as bare strings in the JSON Schema', () => {
  const commitSchema = z.object({ commit: z.unknown() });
  const evidenceSchema = z.object({ items: z.object({ properties: commitSchema }) });

  const builtSchema = z.object({
    properties: z.object({ head: z.unknown(), evidence: evidenceSchema }),
  });

  const written = builtSchema.parse(
    z.toJSONSchema(build.outcomes.built, { io: 'output', unrepresentable: 'any' }),
  );

  expect([
    written.properties.head,
    written.properties.evidence.items.properties.commit,
  ]).toStrictEqual([{ type: 'string' }, { type: 'string' }]);
});
