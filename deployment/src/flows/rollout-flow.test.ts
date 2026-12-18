import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { loadHistoryWithItemEnds } from '../test-utils/load-history-with-item-ends.ts';
import { rolloutFlow } from './rollout-flow.ts';
import { rolloutInput } from './rollout-input.ts';

test('it files one child per repo, keyed from the rollout, and waits for them', async () => {
  const item = {
    key: 'rollout/store-upgrade',
    type: 'rollout',
    title: 'Upgrade the store everywhere',
    body: '',
    fields: {
      repos: ['example/notes', 'example/web'],
      childType: 'chore',
      change: {
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
      },
    },
  };

  const evaluation = await evaluate({
    flow: rolloutFlow,
    item,
    history: buildHistory(rolloutFlow),
  });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      {
        kind: 'file',
        key: 'rollout/store-upgrade/example/notes',
        filing: {
          key: 'rollout/store-upgrade/example/notes',
          type: 'chore',
          title: 'Upgrade the store',
          body: 'Move to the new store.',
          fields: {
            repo: 'example/notes',
            tell: false,
            designMode: 'agent',
            acceptance: ['The repo runs on the new store.'],
            waitsFor: [],
            rollout: 'rollout/store-upgrade',
          },
        },
      },
      {
        kind: 'file',
        key: 'rollout/store-upgrade/example/web',
        filing: {
          key: 'rollout/store-upgrade/example/web',
          type: 'chore',
          title: 'Upgrade the store',
          body: 'Move to the new store.',
          fields: {
            repo: 'example/web',
            tell: false,
            designMode: 'agent',
            acceptance: ['The repo runs on the new store.'],
            waitsFor: [],
            rollout: 'rollout/store-upgrade',
          },
        },
      },
    ],
    verdict: { kind: 'waiting' },
  });
});

test('it keeps waiting, and reports nothing, while a held child has not ended', async () => {
  const item = {
    key: 'rollout/store-upgrade',
    type: 'rollout',
    title: 'Upgrade the store everywhere',
    body: '',
    fields: {
      repos: ['example/notes', 'example/web'],
      childType: 'chore',
      change: {
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
      },
    },
  };

  const history = buildHistory(rolloutFlow).filedItemEnded(
    'rollout/store-upgrade/example/notes',
    'merged',
  );

  const evaluation = await evaluate({ flow: rolloutFlow, item, history });

  expect({
    reports: evaluation.intents.filter((intent) => intent.kind === 'report'),
    verdict: evaluation.verdict,
  }).toStrictEqual({ reports: [], verdict: { kind: 'waiting' } });
});

test('it reports once every child has ended, with the merged, the flagged and each other end', async () => {
  const item = {
    key: 'rollout/store-upgrade',
    type: 'rollout',
    title: 'Upgrade the store everywhere',
    body: '',
    fields: {
      repos: ['example/notes', 'example/web', 'example/cli'],
      childType: 'chore',
      change: {
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
      },
    },
  };

  const history = await loadHistoryWithItemEnds(rolloutFlow, item, [
    { key: 'rollout/store-upgrade/example/notes', reason: 'merged', value: null },
    {
      key: 'rollout/store-upgrade/example/web',
      reason: 'flagged',
      value: {
        pullRequest: { repo: 'example/web', number: 7 },
        note: 'This repo pins an older store on purpose.',
      },
    },
    { key: 'rollout/store-upgrade/example/cli', reason: 'stopped', value: null },
  ]);

  const evaluation = await evaluate({ flow: rolloutFlow, item, history });

  expect({
    reports: evaluation.intents.filter((intent) => intent.kind === 'report'),
    verdict: evaluation.verdict,
  }).toStrictEqual({
    reports: [
      {
        kind: 'report',
        key: 'summary',
        report: 'summary',
        value: {
          merged: ['example/notes'],
          flagged: [
            {
              repo: 'example/web',
              pullRequest: { repo: 'example/web', number: 7 },
              note: 'This repo pins an older store on purpose.',
            },
          ],
          ended: [{ repo: 'example/cli', reason: 'stopped' }],
        },
      },
    ],
    verdict: { kind: 'end', reason: 'reported' },
  });
});

test('it files one child for a repo the rollout names twice, and reports it once', async () => {
  const item = {
    key: 'rollout/store-upgrade',
    type: 'rollout',
    title: 'Upgrade the store everywhere',
    body: '',
    fields: {
      repos: ['example/notes', 'example/notes'],
      childType: 'chore',
      change: {
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
      },
    },
  };

  const history = buildHistory(rolloutFlow).filedItemEnded(
    'rollout/store-upgrade/example/notes',
    'merged',
  );

  const evaluation = await evaluate({ flow: rolloutFlow, item, history });

  expect({
    reports: evaluation.intents.filter((intent) => intent.kind === 'report'),
    verdict: evaluation.verdict,
  }).toStrictEqual({
    reports: [
      {
        kind: 'report',
        key: 'summary',
        report: 'summary',
        value: { merged: ['example/notes'], flagged: [], ended: [] },
      },
    ],
    verdict: { kind: 'end', reason: 'reported' },
  });
});

test('it reports a child closed as flagged with no pull request and note among the other ends', async () => {
  const item = {
    key: 'rollout/store-upgrade',
    type: 'rollout',
    title: 'Upgrade the store everywhere',
    body: '',
    fields: {
      repos: ['example/notes'],
      childType: 'chore',
      change: {
        title: 'Upgrade the store',
        body: 'Move to the new store.',
        acceptance: ['The repo runs on the new store.'],
      },
    },
  };

  const history = buildHistory(rolloutFlow).filedItemEnded(
    'rollout/store-upgrade/example/notes',
    'flagged',
  );

  const evaluation = await evaluate({ flow: rolloutFlow, item, history });

  expect({
    reports: evaluation.intents.filter((intent) => intent.kind === 'report'),
    verdict: evaluation.verdict,
  }).toStrictEqual({
    reports: [
      {
        kind: 'report',
        key: 'summary',
        report: 'summary',
        value: {
          merged: [],
          flagged: [],
          ended: [{ repo: 'example/notes', reason: 'flagged' }],
        },
      },
    ],
    verdict: { kind: 'end', reason: 'reported' },
  });
});

test('it refuses a feature as the type of its children', () => {
  const parsed = rolloutInput.safeParse({
    repos: ['example/notes'],
    childType: 'feature',
    change: { title: 'Upgrade the store', body: '', acceptance: [] },
  });

  expect(parsed.success).toBe(false);
});
