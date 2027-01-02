import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { claimNext, collectWantedRuns, runAttemptTick } from '@boxxy/dispatch';
import type { UnplacedRun } from '@boxxy/dispatch';
import { buildMockStoredEvaluation } from '@boxxy/dispatch/test-utils/build-mock-stored-evaluation';
import type { AnyFlow, AnyRecipe, ItemBase } from '@boxxy/kit';
import { createSQLiteStore, openStoreDatabase } from '@boxxy/store-sqlite';
import { buildHistory, evaluate, loadHistory } from '@boxxy/testing';
import { atc } from '@zgeoff/boxxy-atc/server';
import {
  atcGatewayURL,
  endAtcTurn,
  seedAtcGrant,
  seedAtcRepo,
  spawnRequests,
} from '@zgeoff/boxxy-atc/test-utils/atc-gateway-handlers';
import { buildMockTurnUsage } from '@zgeoff/boxxy-atc/test-utils/build-mock-turn-usage';
import { registerTestCleanup } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { github } from '../../../mocks/network.ts';
import deployment from '../index.ts';
import { buildBugV2 } from '../recipes/build-bug-v2.ts';
import { triageV4 } from '../recipes/triage-v4.ts';
import { buildAttendedDesigned, buildAttendedItem } from '../test-utils/build-attended-item.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { readAtcStartRequest } from '../test-utils/read-atc-start-request.ts';
import { buildBugFlow } from './build-bug-flow.ts';
import { ideaFlow } from './idea-flow.ts';

// A run an evaluation wants, as dispatch claims and starts it on the atc worker.
interface DispatchedRun {
  readonly recipe: AnyRecipe;
  readonly intents: Awaited<ReturnType<typeof evaluate>>['intents'];
  readonly key: string;
  readonly item: ItemBase & { readonly fields: Readonly<Record<string, unknown>> };
}

async function setupTest() {
  const sqlite = await openStoreDatabase(join(createTempDir('dispatch-store').path, 'store.db'));

  registerTestCleanup(() => {
    sqlite.close();
  });

  const store = createSQLiteStore(sqlite);

  const worker = atc({
    url: atcGatewayURL,
    token: 'boxxy-token',
    skillsRoot: '/srv/skills',
    githubToken: 'github-token',
    repos: ['example/notes'],
    fetch,
  }).hosts['atc-session'];

  const readAttempt = async (attemptId: string) => {
    const attempt = await store.withTransaction((transaction) =>
      transaction.readAttempt(attemptId),
    );

    invariant(attempt, `the store has no attempt ${attemptId}`);

    return attempt;
  };

  return {
    readAttempt,

    // stores the item's evaluation, which wants the run, as the refresh loop does
    want: (run: DispatchedRun, now: number) =>
      store.withTransaction(async (transaction) => {
        await transaction.addChange(run.item.key);

        const changes = await transaction.readChanges(run.item.key);

        invariant(changes !== null, `the item ${run.item.key} has no change count`);

        const wanted: UnplacedRun[] = collectWantedRuns({
          item: run.item,
          runsOn: 'live',
          intents: run.intents,
          recipes: [{ name: run.recipe.name, worker: 'atc-session' }],
          ranWith: {
            [run.recipe.name]: {
              recipeHash: 'recipe-hash',
              worker: 'atc-session',
              function: null,
              inputs: {},
            },
          },
          wantedTimes: [],
          now,
        });

        await transaction.writeEvaluation({
          item: run.item.key,
          changes,
          evaluation: buildMockStoredEvaluation(),
          waits: 'evaluated',
          wanted: wanted.map((each) =>
            Object.assign(each, { pool: 'all', sortKey: [each.wantedAt] }),
          ),
        });
      }),

    claim: async (now: number) => {
      const claimed = await claimNext({
        store,
        policy: { limits: [], pools: [{ name: 'all' }] },
        now,
        readWorkerPlugin: () => ({ plugin: 'boxxy-atc', settings: {} }),
      });

      invariant(claimed.kind === 'claimed', 'the claim took no run');

      return claimed.attemptId;
    },

    tick: async (run: DispatchedRun, attemptId: string, now: number) =>
      runAttemptTick({
        store,
        worker,
        attempt: await readAttempt(attemptId),
        timeoutMinutes: run.recipe.timeoutMinutes,
        now,
        plugin: 'boxxy-atc',
        pluginSettings: { 'boxxy-atc': deployment.settings?.['boxxy-atc'] ?? null },
        readStartRequest: (attempt) =>
          readAtcStartRequest({
            attemptId: attempt.attemptId,
            recipe: run.recipe,
            intents: run.intents,
            key: run.key,
            item: { key: run.item.key, title: run.item.title, repo: 'example/notes' },
          }),
        parseOutcome: (_attempt, outcome, value) => {
          const schema = run.recipe.step.outcomes[outcome];

          invariant(schema, `the step has no outcome ${outcome}`);

          const parsed = schema.safeParse(value);

          const result = parsed.success
            ? { ok: true as const, value: parsed.data }
            : { ok: false as const, failure: parsed.error.issues.map((issue) => issue.message) };

          return Promise.resolve(result);
        },
      }),

    // the flow's history as dispatch stored it for the item
    readHistory: async <K extends AnyFlow>(flow: K, item: ItemBase) => {
      const entries = await store.withTransaction((transaction) =>
        transaction.readHistory(item.key),
      );

      const path = join(createTempDir('flow-history').path, 'history.json');

      await Bun.write(path, JSON.stringify({ item, entries }));

      const loaded = await loadHistory(flow, path);

      return loaded.history;
    },
  };
}

test('it carries a bug from filed to merged, and reports it landed when the item asked to hear', async () => {
  const item = {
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
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'merged', {
      commit: 'f0e1d2cf0e1d2cf0e1d2cf0e1d2cf0e1d2cf0e1d',
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'landed',
        report: 'landed',
        value: {
          pullRequest: { repo: 'example/notes', number: 12 },
          commit: 'f0e1d2cf0e1d2cf0e1d2cf0e1d2cf0e1d2cf0e1d',
        },
      },
    ],
    verdict: { kind: 'end', reason: 'merged' },
  });
});

test('it starts the first build with the item as triage wrote it', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const evaluation = await evaluate({
    flow: buildBugFlow,
    item,
    history: buildHistory(buildBugFlow),
  });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/1',
      step: 'build',
      recipe: 'build-bug-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Refuse empty note titles',
        body: 'Saving a note with an empty title stores it with no title.',
        acceptance: ['A note with an empty title is refused with a message that says why.'],
        design: null,
        findings: [],
        notes: [],
        branch: 'boxxy/idea__empty-titles__bug',
        timeLimitMinutes: 60,
      },
      continues: null,
      fields: {},
    },
  ]);
});

test('it merges the heads that review passed and changed-paths listed, and gates on no cited check', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [
        {
          criterion: 'A note with an empty title is refused with a message that says why.',
          kind: 'test',
          ref: 'src/save-note.test.ts: it refuses a note with an empty title',
          commit: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        },
        {
          criterion: 'A note with an empty title is refused with a message that says why.',
          kind: 'check',
          ref: 'ci / e2e',
          commit: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        },
      ],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'b2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1',
      step: 'merge',
      recipe: 'merge-squash-v1',
      state: 'wanted',
      input: {
        pullRequest: { repo: 'example/notes', number: 12 },
        heads: [
          'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          'b2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d',
          'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        ],
        checks: ['noslop'],
      },
      continues: null,
      fields: {},
    },
  ]);
});

test.each([
  ['an owner-held path changed', ['src/save-note.ts', 'README.md'], false, ['README.md']],
  ['changed-paths cut the list short', ['src/save-note.ts'], true, []],
])(
  'it reports only the owner-held paths and waits for a go-ahead when %s',
  async (_case, paths, truncated, ownerHeldPaths) => {
    const item = {
      key: 'idea/empty-titles/bug',
      type: 'bug',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
        acceptance: ['A note with an empty title is refused with a message that says why.'],
        waitsFor: [],
        rollout: null,
      },
    };

    const history = buildHistory(buildBugFlow)
      .done('build', 'build/1', 'built', {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
      .done(
        'changedPaths',
        'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        'listed',
        {
          head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          paths,
          truncated,
        },
      );

    const evaluation = await evaluate({ flow: buildBugFlow, item, history });

    expect({
      intents: evaluation.intents,
      verdict: evaluation.verdict,
      awaits: evaluation.awaits,
    }).toStrictEqual({
      intents: [
        {
          kind: 'report',
          key: 'go-ahead/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          report: 'goAheadNeeded',
          value: {
            pullRequest: { repo: 'example/notes', number: 12 },
            head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
            paths: ownerHeldPaths,
            reply: 'goAhead',
          },
        },
      ],
      verdict: { kind: 'waiting' },
      awaits: ['goAhead'],
    });
  },
);

test('it goes on to the merge after the owner gives the go-ahead', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['README.md'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1',
      step: 'merge',
      recipe: 'merge-squash-v1',
      state: 'wanted',
      input: {
        pullRequest: { repo: 'example/notes', number: 12 },
        heads: [
          'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        ],
        checks: ['noslop'],
      },
      continues: null,
      fields: {},
    },
    {
      kind: 'report',
      key: 'go-ahead/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      report: 'goAheadNeeded',
      value: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['README.md'],
        reply: 'goAhead',
      },
    },
  ]);
});

test.each([
  [
    'from a caller that is neither the owner nor his lead agent',
    'builder',
    12,
    'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
  ],
  ['for another pull request', 'owner', 13, 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11'],
  ['for another head', 'lead-agent', 12, 'c3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e'],
])('it skips a go-ahead %s', async (_case, by, number, head) => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number },
        head,
        decision: 'merge',
        findings: [],
      },
      by,
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['AGENTS.md'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: { kind: 'waiting' },
    awaits: ['goAhead'],
  });
});

test("it sends the build back with the owner's findings when the go-ahead asks for changes", async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        decision: 'changes',
        findings: ['Keep the readme to the save rule.'],
      },
      by: 'lead-agent',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['README.md'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toContainEqual({
    kind: 'start',
    key: 'build/2',
    step: 'build',
    recipe: 'build-bug-v2',
    state: 'wanted',
    input: {
      repo: 'example/notes',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      design: null,
      findings: ['Keep the readme to the save rule.'],
      notes: [],
      branch: 'boxxy/idea__empty-titles__bug',
      timeLimitMinutes: 60,
    },
    continues: 'build/1',
    fields: {},
  });
});

test('it ends the item when the go-ahead says stop', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        decision: 'stop',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['README.md'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({ kind: 'end', reason: 'stopped' });
});

test("it sends the build back with the review's findings, continuing the build's session", async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      findings: ['Name the limit on the title length.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/2',
      step: 'build',
      recipe: 'build-bug-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Refuse empty note titles',
        body: 'Saving a note with an empty title stores it with no title.',
        acceptance: ['A note with an empty title is refused with a message that says why.'],
        design: null,
        findings: ['Name the limit on the title length.'],
        notes: [],
        branch: 'boxxy/idea__empty-titles__bug',
        timeLimitMinutes: 60,
      },
      continues: 'build/1',
      fields: {},
    },
  ]);
});

test('it runs a fixes review of the new head after review findings sent the build back', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      findings: ['Name the limit on the title length.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'c3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'review/2',
      step: 'review',
      recipe: 'review-noslop-v2',
      state: 'wanted',
      input: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'c3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e',
        earlierHead: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        fixes: true,
      },
      continues: null,
      fields: {},
    },
    {
      kind: 'start',
      key: 'changed-paths/example/notes/12/c3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e',
      step: 'changed-paths',
      recipe: 'changed-paths-v1',
      state: 'wanted',
      input: {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'c3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e5fc3d4e',
      },
      continues: null,
      fields: {},
    },
  ]);
});

test('it asks for a ruling on the fourth send-back from review', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = [1, 2, 3, 4].reduce(
    (built, round) =>
      built
        .done('build', `build/${round}`, 'built', {
          pullRequest: { repo: 'example/notes', number: 12 },
          head: String(round).repeat(40),
          evidence: [],
          openItems: [],
          unusual: null,
          friction: [],
        })
        .done('review', `review/${round}`, 'changes-requested', {
          head: String(round).repeat(40),
          findings: ['Name the limit on the title length.'],
        })
        .done(
          'changedPaths',
          `changed-paths/example/notes/12/${String(round).repeat(40)}`,
          'listed',
          {
            head: String(round).repeat(40),
            paths: ['src/save-note.ts'],
            truncated: false,
          },
        ),
    buildHistory(buildBugFlow),
  );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    awaits: ['ruling'],
    intents: [
      {
        key: 'ruling/example/notes/12/4444444444444444444444444444444444444444/1',
        kind: 'report',
        report: 'rulingNeeded',
        value: {
          cause: 'review',
          findings: ['Name the limit on the title length.'],
          head: '4444444444444444444444444444444444444444',
          pullRequest: {
            number: 12,
            repo: 'example/notes',
          },
          reply: 'ruling',
        },
      },
    ],
    verdict: {
      kind: 'waiting',
    },
  });
});

test('it asks for an attended design session, with the prompt filled in for the item, and waits for the design', async () => {
  const attendedItem = buildAttendedItem('bug');

  const evaluation = await evaluate({
    flow: buildBugFlow,
    item: attendedItem,
    history: buildHistory(buildBugFlow),
  });

  const itemJson = JSON.stringify(
    {
      item: 'idea/empty-titles/bug',
      repo: 'example/notes',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      acceptance: [],
    },
    null,
    2,
  );

  expect({ intents: evaluation.intents, awaits: evaluation.awaits }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'design-session',
        report: 'designWanted',
        value: {
          item: 'idea/empty-titles/bug',
          title: 'Refuse empty note titles',
          repo: 'example/notes',
          prompt: expect.stringContaining(itemJson),
          reply: 'attendedDesign',
        },
      },
    ],
    awaits: ['attendedDesign'],
  });

  expect(JSON.stringify(evaluation.intents)).not.toContain('{{ input }}');
});

test('it files an attended design as an agent design is filed, and builds from its text and acceptance', async () => {
  const attendedItem = buildAttendedItem('bug');

  const sent = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    { name: 'attendedDesign', value: buildAttendedDesigned(), by: 'owner' },
  ]);

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history: sent });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toStrictEqual([
    {
      kind: 'file',
      key: 'idea/empty-titles/bug/part/title-check',
      filing: {
        key: 'idea/empty-titles/bug/part/title-check',
        type: 'designed-feature',
        title: 'Check the title in the store',
        body: '## Design\n\nThe store refuses an empty title.',
        fields: {
          repo: 'example/notes',
          tell: false,
          designMode: 'agent',
          acceptance: ['The store refuses an empty title.'],
          waitsFor: [],
          rollout: null,
        },
      },
    },
    {
      kind: 'file',
      key: 'idea/empty-titles/bug/part/title-error',
      filing: {
        key: 'idea/empty-titles/bug/part/title-error',
        type: 'designed-feature',
        title: 'Show the refusal in the web app',
        body: '## Design\n\nThe form shows the message.',
        fields: {
          repo: 'zgeoff/impz',
          tell: false,
          designMode: 'agent',
          acceptance: ['The form shows why a title was refused.'],
          waitsFor: [
            {
              type: 'designed-feature',
              key: 'idea/empty-titles/bug/part/title-check',
              filing: {
                title: 'Check the title in the store',
                body: '## Design\n\nThe store refuses an empty title.',
                fields: {
                  repo: 'example/notes',
                  tell: false,
                  designMode: 'agent',
                  acceptance: ['The store refuses an empty title.'],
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
    {
      kind: 'file',
      key: 'idea/empty-titles/bug/design/follow-up-1',
      filing: {
        key: 'idea/empty-titles/bug/design/follow-up-1',
        type: 'idea',
        title: 'Trim titles',
        body: 'Trim a title before it is saved.',
        fields: { repo: 'example/notes' },
      },
    },
  ]);

  const built = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    { name: 'attendedDesign', value: buildAttendedDesigned(), by: 'owner' },
  ]);

  const afterParts = await evaluate({
    flow: buildBugFlow,
    item: attendedItem,
    history: built.filedItemEnded('idea/empty-titles/bug/part/title-check', 'merged'),
  });

  expect(afterParts.intents).toContainEqual(
    expect.objectContaining({
      kind: 'start',
      key: 'build/1',
      input: {
        repo: 'example/notes',
        title: 'Refuse empty note titles',
        body: 'Saving a note with an empty title stores it with no title.',
        acceptance: ['A note with an empty title is refused with a message that says why.'],
        design: '# Empty titles\n\nRefuse the note with a message.',
        findings: [],
        notes: [],
        branch: 'boxxy/idea__empty-titles__bug',
        timeLimitMinutes: 60,
      },
    }),
  );
});

test('it builds from the design location when an attended design has one', async () => {
  const attendedItem = buildAttendedItem('bug');

  const history = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    {
      name: 'attendedDesign',
      value: {
        ...buildAttendedDesigned(),
        location: 'docs/design/titles.md',
        parts: [],
        followUps: [],
      },
      by: 'lead-agent',
    },
  ]);

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history });

  expect(evaluation.intents).toContainEqual(
    expect.objectContaining({
      key: 'build/1',
      input: expect.objectContaining({ design: 'docs/design/titles.md' }),
    }),
  );
});

test('it waits for the part that blocks an attended item before it builds', async () => {
  const attendedItem = buildAttendedItem('bug');

  const history = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    { name: 'attendedDesign', value: buildAttendedDesigned(), by: 'owner' },
  ]);

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'start')).toStrictEqual([]);
});

test('it ends an item dropped, with the reason, when the owner drops the attended design', async () => {
  const attendedItem = buildAttendedItem('bug');

  const history = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    {
      name: 'attendedDesign',
      value: { outcome: 'dropped', reason: 'Not worth doing.' },
      by: 'owner',
    },
  ]);

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'dropped',
    value: { reason: 'Not worth doing.' },
  });
});

test('it skips an attended design from a caller that is neither the owner nor his lead agent', async () => {
  const attendedItem = buildAttendedItem('bug');

  const history = await loadHistoryWithSenders(buildBugFlow, attendedItem, [
    { name: 'attendedDesign', value: buildAttendedDesigned(), by: 'builder' },
  ]);

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history });

  expect({
    starts: evaluation.intents.filter((intent) => intent.kind === 'start'),
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({ starts: [], verdict: { kind: 'waiting' }, awaits: ['attendedDesign'] });
});

test('it sends the design session report, and keeps waiting, for an item that sent the old design report', async () => {
  const attendedItem = buildAttendedItem('bug');

  const history = await loadHistoryWithSenders(
    buildBugFlow,
    attendedItem,
    [
      {
        name: 'designed',
        value: { location: 'docs/design/titles.md', acceptance: [] },
        by: 'owner',
      },
    ],
    [{ key: 'design-wanted', report: 'designWanted' }],
  );

  const evaluation = await evaluate({ flow: buildBugFlow, item: attendedItem, history });

  expect({
    reports: evaluation.intents.map((intent) => (intent.kind === 'report' ? intent.key : null)),
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    reports: ['design-session'],
    verdict: { kind: 'waiting' },
    awaits: ['attendedDesign'],
  });
});

test('it files each item the bug waits for and builds nothing until it ends', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [
        {
          type: 'bug',
          key: 'idea/store-upgrade/bug',
          filing: {
            title: 'Upgrade the store',
            body: 'Move to the new store.',
            fields: { repo: 'example/notes' },
          },
        },
      ],
      rollout: null,
    },
  };

  const evaluation = await evaluate({
    flow: buildBugFlow,
    item,
    history: buildHistory(buildBugFlow),
  });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'file',
      key: 'idea/store-upgrade/bug',
      filing: {
        key: 'idea/store-upgrade/bug',
        type: 'bug',
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        fields: { repo: 'example/notes' },
      },
    },
  ]);
});

test("it files a builder's open item for another repo, and none for the item's own repo", async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'built', {
    pullRequest: { repo: 'example/notes', number: 12 },
    head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
    evidence: [],
    openItems: [
      { title: 'Trim titles on import', body: 'The importer keeps trailing spaces.', repo: null },
      { title: 'Show the title rule', body: 'The editor hides the rule.', repo: 'example/web' },
      { title: 'Trim titles on save', body: 'Saving keeps spaces.', repo: 'Example/Notes' },
    ],
    unusual: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toStrictEqual([
    {
      kind: 'file',
      key: 'idea/empty-titles/bug/build/1/open-item-2',
      filing: {
        key: 'idea/empty-titles/bug/build/1/open-item-2',
        type: 'idea',
        title: 'Show the title rule',
        body: 'The editor hides the rule.',
        fields: { repo: 'example/web' },
      },
    },
  ]);
});

test('it files an open item that a later round reports again only once for its repo', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [
        { title: 'Trim titles on import', body: 'It keeps spaces.', repo: 'example/importer' },
      ],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      findings: ['Name the rule in the message.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'bbb2222bbb2222bbb2222bbb2222bbb2222bbb22',
      evidence: [],
      openItems: [
        { title: 'Trim titles on import', body: 'Reworded.', repo: 'Example/Importer' },
        { title: 'Trim titles on import', body: 'The same in the app.', repo: 'example/web' },
      ],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(
    evaluation.intents.filter((intent) => intent.kind === 'file').map((intent) => intent.key),
  ).toStrictEqual([
    'idea/empty-titles/bug/build/1/open-item-1',
    'idea/empty-titles/bug/build/2/open-item-2',
  ]);
});

test('it tells the next round which open items it filed, in the notes', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [
        { title: 'Trim titles on import', body: 'It keeps spaces.', repo: 'example/importer' },
        { title: 'Trim titles on save', body: 'Saving keeps spaces.', repo: 'example/notes' },
      ],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      findings: ['Name the rule in the message.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents.find((intent) => intent.key === 'build/2')).toMatchObject({
    input: {
      notes: [
        'boxxy already filed "Trim titles on import" for example/importer. Leave that work out of `openItems`, in any words.',
      ],
    },
  });
});

test('it files no open item of a build that names a pull request in another repo', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'built', {
    pullRequest: { repo: 'example/web', number: 12 },
    head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
    evidence: [],
    openItems: [
      { title: 'Trim titles on import', body: 'It keeps spaces.', repo: 'example/importer' },
    ],
    unusual: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'file')).toStrictEqual([]);
});

test.each([
  [
    'a conflict',
    { cause: 'conflict', failed: [] },
    'The pull request conflicts with its base branch. Rebase, fix the conflict, then push.',
  ],
  [
    'red checks',
    { cause: 'checks-red', failed: ['ci / test', 'noslop'] },
    'These required checks failed at the head: ci / test, noslop. Fix each one, then push.',
  ],
] as const)(
  'it sends the build back when the merge asks for repair of %s',
  async (_case, repair, finding) => {
    const item = {
      key: 'idea/empty-titles/bug',
      type: 'bug',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
        acceptance: [],
        waitsFor: [],
        rollout: null,
      },
    };

    const history = buildHistory(buildBugFlow)
      .done('build', 'build/1', 'built', {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
      .done(
        'changedPaths',
        'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        'listed',
        {
          head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          paths: ['src/save-note.ts'],
          truncated: false,
        },
      )
      .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'repair', {
        cause: repair.cause,
        failed: [...repair.failed],
      });

    const evaluation = await evaluate({ flow: buildBugFlow, item, history });

    expect(evaluation.intents).toStrictEqual([
      {
        kind: 'start',
        key: 'build/2',
        step: 'build',
        recipe: 'build-bug-v2',
        state: 'wanted',
        input: {
          repo: 'example/notes',
          title: 'Refuse empty note titles',
          body: 'Saving a note with an empty title stores it with no title.',
          acceptance: [],
          design: null,
          findings: [finding],
          notes: [],
          branch: 'boxxy/idea__empty-titles__bug',
          timeLimitMinutes: 60,
        },
        continues: 'build/1',
        fields: {},
      },
    ]);
  },
);

test('it sends the build back when the head moved before the merge', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'stale', {
      head: 'e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a',
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents).toStrictEqual([
    {
      kind: 'start',
      key: 'build/2',
      step: 'build',
      recipe: 'build-bug-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Refuse empty note titles',
        body: 'Saving a note with an empty title stores it with no title.',
        acceptance: [],
        design: null,
        findings: [
          "The pull request's head moved to e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a before the merge. Check the head, then push.",
        ],
        notes: [],
        branch: 'boxxy/idea__empty-titles__bug',
        timeLimitMinutes: 60,
      },
      continues: 'build/1',
      fields: {},
    },
  ]);
});

test('it holds the item with the name of a merge outcome it cannot act on', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'closed', {});

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'hold',
    reason: 'merge closed',
    key: 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1',
  });
});

test.each([
  { outcome: 'blocked', reason: 'the merge job may not write to the repo example/notes' },
  { outcome: 'refused', reason: 'At least 1 approving review is required.' },
] as const)(
  'it holds the item with the reason the merge gave when it was $outcome',
  async (row) => {
    const item = {
      key: 'idea/empty-titles/bug',
      type: 'bug',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
        acceptance: [],
        waitsFor: [],
        rollout: null,
      },
    };

    const history = buildHistory(buildBugFlow)
      .done('build', 'build/1', 'built', {
        pullRequest: { repo: 'example/notes', number: 12 },
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
      .done(
        'changedPaths',
        'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        'listed',
        {
          head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          paths: ['src/save-note.ts'],
          truncated: false,
        },
      )
      .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', row.outcome, {
        reason: row.reason,
      });

    const evaluation = await evaluate({ flow: buildBugFlow, item, history });

    expect(evaluation.verdict).toStrictEqual({
      kind: 'hold',
      reason: `merge ${row.outcome}: ${row.reason}`,
      key: 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1',
    });
  },
);

test("it holds on the merge's key once each attempt stalls, so a person can retry the merge", async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'stalled', {
      pending: ['ci / test'],
    })
    .done('merge', 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1', 'stalled', {
      pending: ['ci / test'],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'hold',
    reason: 'attempts used up',
    key: 'merge/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11/1',
  });
});

test('it holds the item when review requests changes on a head the build did not push', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 12 },
      head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'b2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d4eb2c3d',
      findings: ['Name the limit on the title length.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
      'listed',
      {
        head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        paths: ['src/save-note.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: { kind: 'hold', reason: 'review or changed-paths failed', key: 'review/1' },
  });
});

test.each([
  ['refused-action', 'The push to the branch was refused.'],
  ['waiting-for-alert-clear', 'The fix is deployed.'],
] as const)(
  'it asks the owner when a bug without an alert is blocked by %s',
  async (cause, reason) => {
    const item = {
      key: 'idea/empty-titles/bug',
      type: 'bug',
      title: 'Refuse empty note titles',
      body: 'Saving a note with an empty title stores it with no title.',
      fields: {
        repo: 'example/notes',
        tell: false,
        designMode: 'agent',
        acceptance: [],
        waitsFor: [],
        rollout: null,
      },
    };

    const history = buildHistory(buildBugFlow).done('build', 'build/1', 'blocked', {
      cause,
      reason,
      friction: [],
    });

    const evaluation = await evaluate({ flow: buildBugFlow, item, history });

    expect({
      intents: evaluation.intents,
      verdict: evaluation.verdict,
      awaits: evaluation.awaits,
    }).toStrictEqual({
      intents: [
        {
          kind: 'report',
          key: 'blocked/build/1',
          report: 'buildBlocked',
          value: {
            build: 'build/1',
            cause,
            reason,
            reply: 'unblock',
          },
        },
      ],
      verdict: { kind: 'waiting' },
      awaits: ['unblock'],
    });
  },
);

test('it ends the item when the owner stops a blocked build', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'unblock',
      value: { build: 'build/1', decision: 'stop' },
      by: 'owner',
    },
  ]);

  const history = sent.done('build', 'build/1', 'blocked', {
    cause: 'refused-action',
    reason: 'The push to the branch was refused.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({ kind: 'end', reason: 'stopped' });
});

test('it skips an answer to another build, and builds on with the answer to this one', async () => {
  const item = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'unblock',
      value: { build: 'build/7', decision: 'stop', findings: [] },
      by: 'owner',
    },
    {
      name: 'unblock',
      value: { build: 'build/1', decision: 'continue', findings: ['Push to a new branch.'] },
      by: 'owner',
    },
  ]);

  const history = sent.done('build', 'build/1', 'blocked', {
    cause: 'refused-action',
    reason: 'The push to the branch was refused.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.intents.filter((intent) => intent.kind === 'start')).toStrictEqual([
    {
      kind: 'start',
      key: 'build/2',
      step: 'build',
      recipe: 'build-bug-v2',
      state: 'wanted',
      input: {
        repo: 'example/notes',
        title: 'Refuse empty note titles',
        body: 'Saving a note with an empty title stores it with no title.',
        acceptance: [],
        design: null,
        findings: [
          'The last build ended blocked: The push to the branch was refused.',
          'Push to a new branch.',
        ],
        notes: [],
        branch: 'boxxy/idea__empty-titles__bug',
        timeLimitMinutes: 60,
      },
      continues: 'build/1',
      fields: {},
    },
  ]);
});

test('it ends a rollout child flagged, before review, when its builder names something unusual', async () => {
  const item = {
    key: 'rollout/store-upgrade/example/notes',
    type: 'bug',
    title: 'Upgrade the store',
    body: 'Move to the new store.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: [],
      waitsFor: [],
      rollout: 'rollout/store-upgrade',
    },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'built', {
    pullRequest: { repo: 'example/notes', number: 12 },
    head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
    evidence: [],
    openItems: [],
    unusual: 'This repo pins an older store on purpose.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'flagged',
      value: {
        pullRequest: { repo: 'example/notes', number: 12 },
        note: 'This repo pins an older store on purpose.',
      },
    },
  });
});

test("it runs a bug's triage on the atc worker through dispatch, and files the bug from the agent's outcome", async () => {
  const ctx = await setupTest();

  seedAtcGrant({ token: 'boxxy-token', scopes: ['spawn', 'read', 'kill', 'message'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'example/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/example/notes.git',
    branches: { main: '3333333333333333333333333333333333333333' },
  });

  const idea = {
    key: 'idea/empty-titles',
    type: 'idea',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: { repo: 'example/notes', tell: false, designMode: 'agent' },
  };

  const accepted = {
    type: 'bug' as const,
    designMode: 'agent' as const,
    body: 'Saving a note with an empty title stores it with no title.',
    acceptance: ['A note with an empty title is refused with a message that says why.'],
    waitsFor: [],
    friction: [],
  };

  const triaging = await evaluate({ flow: ideaFlow, item: idea, history: buildHistory(ideaFlow) });

  const run = { recipe: triageV4, intents: triaging.intents, key: 'triage/1', item: idea };

  await ctx.want(run, 1000);

  const attemptId = await ctx.claim(1000);

  await ctx.tick(run, attemptId, 2000);

  endAtcTurn(attemptId, {
    kind: 'result',
    result: 'Accepted as a bug.',
    output: { result: { outcome: 'accepted', value: accepted } },
    usage: buildMockTurnUsage(),
  });

  await ctx.tick(run, attemptId, 3000);

  const filed = await evaluate({
    flow: ideaFlow,
    item: idea,
    history: await ctx.readHistory(ideaFlow, idea),
  });

  expect({ spawns: spawnRequests, intents: filed.intents }).toStrictEqual({
    spawns: [
      expect.objectContaining({
        agent: 'boxxy-read',
        daemon: 'geoffcloud-home',
        target: 'geoffcloud-home',
        workspace: { kind: 'git', url: 'https://github.com/example/notes.git', ref: 'main' },
        idempotencyKey: attemptId,
      }),
    ],
    intents: [expect.objectContaining({ kind: 'file', key: 'idea/empty-titles/bug' })],
  });
});

test("it runs a bug's build on the atc worker through dispatch, and wants the review of the pull request the agent's outcome names", async () => {
  const ctx = await setupTest();

  seedAtcGrant({ token: 'boxxy-token', scopes: ['spawn', 'read', 'kill', 'message'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'example/notes', defaultBranch: 'master' });

  seedAtcRepo({
    url: 'https://github.com/example/notes.git',
    branches: { master: '3333333333333333333333333333333333333333' },
  });

  const bug = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const built = {
    pullRequest: { repo: 'example/notes', number: 12 },
    head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
    evidence: [],
    openItems: [],
    unusual: null,
    friction: [],
  };

  const building = await evaluate({
    flow: buildBugFlow,
    item: bug,
    history: buildHistory(buildBugFlow),
  });

  const run = { recipe: buildBugV2, intents: building.intents, key: 'build/1', item: bug };

  await ctx.want(run, 1000);

  const attemptId = await ctx.claim(1000);

  await ctx.tick(run, attemptId, 2000);

  endAtcTurn(attemptId, {
    kind: 'result',
    result: 'Opened the pull request.',
    output: { result: { outcome: 'built', value: built } },
    usage: buildMockTurnUsage(),
  });

  await ctx.tick(run, attemptId, 3000);

  const reviewing = await evaluate({
    flow: buildBugFlow,
    item: bug,
    history: await ctx.readHistory(buildBugFlow, bug),
  });

  expect({ spawns: spawnRequests, intents: reviewing.intents }).toStrictEqual({
    spawns: [
      expect.objectContaining({
        agent: 'boxxy-build-bug',
        prompt: expect.toInclude('Your `grafana` tools read them'),
        daemon: 'geoffcloud-home',
        target: 'geoffcloud-home',
        workspace: { kind: 'git', url: 'https://github.com/example/notes.git', ref: 'master' },
        idempotencyKey: attemptId,
      }),
    ],
    intents: [
      expect.objectContaining({
        kind: 'start',
        key: 'review/1',
        state: 'wanted',
        input: expect.objectContaining({
          head: 'aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
          pullRequest: { repo: 'example/notes', number: 12 },
        }),
      }),
      expect.objectContaining({
        kind: 'start',
        key: 'changed-paths/example/notes/12/aaa1111aaa1111aaa1111aaa1111aaa1111aaa11',
        state: 'wanted',
      }),
    ],
  });
});

test("it returns a build attempt that atc ends at the account's usage limit, and dispatch starts the build again in a fresh session", async () => {
  const ctx = await setupTest();

  seedAtcGrant({ token: 'boxxy-token', scopes: ['spawn', 'read', 'kill', 'message'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'example/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/example/notes.git',
    branches: { main: '3333333333333333333333333333333333333333' },
  });

  const bug = {
    key: 'idea/empty-titles/bug',
    type: 'bug',
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'agent',
      acceptance: ['A note with an empty title is refused with a message that says why.'],
      waitsFor: [],
      rollout: null,
    },
  };

  const building = await evaluate({
    flow: buildBugFlow,
    item: bug,
    history: buildHistory(buildBugFlow),
  });

  const run = { recipe: buildBugV2, intents: building.intents, key: 'build/1', item: bug };

  await ctx.want(run, 1000);

  const first = await ctx.claim(1000);

  await ctx.tick(run, first, 2000);

  endAtcTurn(first, {
    kind: 'failed',
    reason: 'usage_limit',
    detail: "You've hit your usage limit.",
    usage: null,
  });

  const returned = await ctx.tick(run, first, 3000);

  const rebuilding = await evaluate({
    flow: buildBugFlow,
    item: bug,
    history: await ctx.readHistory(buildBugFlow, bug),
  });

  await ctx.want({ ...run, intents: rebuilding.intents }, 4000);

  const second = await ctx.claim(3000 + 60 * 60_000);

  await ctx.tick(run, second, 3000 + 61 * 60_000);

  expect({ returned, again: await ctx.readAttempt(second) }).toStrictEqual({
    returned: 'returned',
    again: expect.objectContaining({
      key: 'build/1',
      attempt: 2,
      state: 'running',
      session: 'geoffcloud-home.5e1f00d2.s2#1',
    }),
  });
});

test('it asks the owner about a blocked build of an alert item, and waits for his answer or the alert to clear', async () => {
  const item = {
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: 'backup/restic is 2h late',
    fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'blocked', {
    cause: 'missing-input',
    reason: 'Only deleting the dead job fixes this: kubectl -n backup delete job restic-1.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'blocked/build/1',
        report: 'buildBlocked',
        value: {
          build: 'build/1',
          cause: 'missing-input',
          reason: 'Only deleting the dead job fixes this: kubectl -n backup delete job restic-1.',
          reply: 'unblock',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    awaits: ['alertCleared', 'unblock'],
  });
});

test('it waits only for the alert to clear when the alert build confirms a deployed fix', async () => {
  const item = {
    key: 'alert/ArchiveDelay/b1a4d632fe925087/2026-11-18T03:00:00.000Z',
    type: 'bug',
    title: 'ArchiveDelay: nightly archive is late',
    body: 'The latest archive missed its deadline.',
    fields: { repo: 'example/archive', acceptance: [], alert: 'ArchiveDelay' },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'blocked', {
    cause: 'waiting-for-alert-clear',
    reason: 'Pull request 24 fixed the schedule and the release run deployed it.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: { kind: 'waiting' },
    awaits: ['alertCleared'],
  });
});

test.each([
  ['service:alert-feed', 'missing-input', 'The backup job needs to be restarted.'],
  ['lead-agent', 'missing-input', 'The backup job needs to be restarted.'],
  ['service:alert-feed', 'waiting-for-alert-clear', 'The fix for the backup schedule is deployed.'],
] as const)(
  'it ends an alert item cleared on a message from %s when blocked by %s',
  async (by, cause, reason) => {
    const item = {
      key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
      type: 'bug',
      title: 'CronJobStale: backup/restic is 2h late',
      body: 'backup/restic is 2h late',
      fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
    };

    const sent = await loadHistoryWithSenders(buildBugFlow, item, [
      {
        name: 'alertCleared',
        value: {
          alertname: 'CronJobStale',
          fingerprint: '6f2c0a1b2c3d4e5f',
          startsAt: '2026-12-20T04:10:00.000Z',
          clearedAt: '2026-12-20T05:00:00.000Z',
        },
        by,
      },
    ]);

    const history = sent.done('build', 'build/1', 'blocked', {
      cause,
      reason,
      friction: [],
    });

    const evaluation = await evaluate({ flow: buildBugFlow, item, history });

    expect(evaluation.verdict).toStrictEqual({
      kind: 'end',
      reason: 'cleared',
      value: {
        alertname: 'CronJobStale',
        fingerprint: '6f2c0a1b2c3d4e5f',
        startsAt: '2026-12-20T04:10:00.000Z',
        clearedAt: '2026-12-20T05:00:00.000Z',
        pullRequest: null,
      },
    });
  },
);

test("it builds on with the owner's answer to a blocked alert item when the alert also cleared", async () => {
  const item = {
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: 'backup/restic is 2h late',
    fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'alertCleared',
      value: {
        alertname: 'CronJobStale',
        fingerprint: '6f2c0a1b2c3d4e5f',
        startsAt: '2026-12-20T04:10:00.000Z',
        clearedAt: '2026-12-20T05:00:00.000Z',
      },
      by: 'service:alert-feed',
    },
    {
      name: 'unblock',
      value: { build: 'build/1', decision: 'continue', findings: ['Fix the job so it can run.'] },
      by: 'owner',
    },
  ]);

  const history = sent.done('build', 'build/1', 'blocked', {
    cause: 'missing-input',
    reason: 'Only deleting the dead job fixes this.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  const started = evaluation.intents.filter((intent) => intent.kind === 'start');

  expect(started.map((intent) => intent.key)).toStrictEqual(['build/2']);
});

test("it ends an alert item cleared at its second blocked build when the alert cleared after the owner's answer to the first", async () => {
  const item = {
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: 'backup/restic is 2h late',
    fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'unblock',
      value: { build: 'build/1', decision: 'continue', findings: ['Fix the job so it can run.'] },
      by: 'owner',
    },
    {
      name: 'alertCleared',
      value: {
        alertname: 'CronJobStale',
        fingerprint: '6f2c0a1b2c3d4e5f',
        startsAt: '2026-12-20T04:10:00.000Z',
        clearedAt: '2026-12-20T05:00:00.000Z',
      },
      by: 'service:alert-feed',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'blocked', {
      cause: 'missing-input',
      reason: 'Only deleting the dead job fixes this.',
      friction: [],
    })
    .done('build', 'build/2', 'blocked', {
      cause: 'missing-input',
      reason: 'The job still needs deleting.',
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect(evaluation.verdict).toStrictEqual({
    kind: 'end',
    reason: 'cleared',
    value: {
      alertname: 'CronJobStale',
      fingerprint: '6f2c0a1b2c3d4e5f',
      startsAt: '2026-12-20T04:10:00.000Z',
      clearedAt: '2026-12-20T05:00:00.000Z',
      pullRequest: null,
    },
  });
});

test('it skips an alert-cleared message from a caller that is neither the alert feed nor a steering sender', async () => {
  const item = {
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: 'backup/restic is 2h late',
    fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'alertCleared',
      value: {
        alertname: 'CronJobStale',
        fingerprint: '6f2c0a1b2c3d4e5f',
        startsAt: '2026-12-20T04:10:00.000Z',
        clearedAt: '2026-12-20T05:00:00.000Z',
      },
      by: 'service:somebody',
    },
  ]);

  const history = sent.done('build', 'build/1', 'blocked', {
    cause: 'missing-input',
    reason: 'Only deleting the dead job fixes this.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: { kind: 'waiting' },
    awaits: ['unblock', 'alertCleared'],
  });
});

test.each([
  ['a caller that is not a steering sender', 'service:somebody', 'build/1'],
  ['a steering sender for another build', 'lead-agent', 'build/9'],
])('it keeps a blocked alert item waiting on an unblock from %s', async (_case, by, build) => {
  const item = {
    key: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:10:00.000Z',
    type: 'bug',
    title: 'CronJobStale: backup/restic is 2h late',
    body: 'backup/restic is 2h late',
    fields: { repo: 'example/notes', acceptance: [], alert: 'CronJobStale' },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'unblock',
      value: { build, decision: 'continue', findings: ['Fix the job so it can run.'] },
      by,
    },
  ]);

  const history = sent.done('build', 'build/1', 'blocked', {
    cause: 'missing-input',
    reason: 'Only deleting the dead job fixes this.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    verdict: evaluation.verdict,
    started: evaluation.intents.filter((intent) => intent.kind === 'start'),
  }).toStrictEqual({ verdict: { kind: 'waiting' }, started: [] });
});
