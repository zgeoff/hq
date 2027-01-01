import { expect, test } from 'bun:test';
import { workflowFailing } from '@zgeoff/boxxy-pepys-feed';
import { bug } from '../item-types/bug.ts';
import { redMain } from './red-main.ts';
import { renderRedMainBody } from './render-red-main-body.ts';

function setupTest() {
  return { file: redMain.file };
}

test('it files one urgent bug for a failing main.yml, with its key, title, body and fields', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const payload = workflowFailing.payload.parse(row);

  expect(ctx.file({ at: '2026-12-19T10:00:00.000Z', live: [], payload })).toStrictEqual([
    {
      key: 'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
      type: 'bug',
      title: 'Main is failing in wren/kite',
      body: renderRedMainBody('Main', payload),
      fields: {
        repo: 'wren/kite',
        urgent: true,
        acceptance: [
          'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.',
        ],
        endsUnresolved: true,
      },
    },
  ]);
});

test("it files fields that fit the bug item type's input", () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [],
    payload: workflowFailing.payload.parse(row),
  });

  expect(bug.schema.parse(filings[0]?.fields)).toMatchObject({
    repo: 'wren/kite',
    urgent: true,
    endsUnresolved: true,
  });
});

test('it files a bug named by its file for a scheduled workflow that fails on the default branch', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/nightly.yml',
    event: 'schedule',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const payload = workflowFailing.payload.parse(row);

  expect(ctx.file({ at: '2026-12-19T10:00:00.000Z', live: [], payload })).toMatchObject([
    {
      key: 'red-main/wren/kite/.github/workflows/nightly.yml/schedule/2026-12-19T08:30:00.000Z/50103693619/1',
      type: 'bug',
      title: 'nightly.yml is failing in wren/kite',
      body: renderRedMainBody('nightly.yml', payload),
    },
  ]);
});

test('it files one bug each for two workflows that fail on one commit', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/release.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const first = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [],
    payload: workflowFailing.payload.parse(row),
  });

  const second = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: first.map((filing) => filing.key),
    payload: workflowFailing.payload.parse({
      ...row,
      workflowPath: '.github/workflows/sync.yml',
      runID: 50_103_693_620,
    }),
  });

  expect([...first, ...second].map((filing) => filing.key)).toStrictEqual([
    'red-main/wren/kite/.github/workflows/release.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    'red-main/wren/kite/.github/workflows/sync.yml/push/2026-12-19T08:30:00.000Z/50103693620/1',
  ]);
});

test('it files nothing for a break while a bug of it filed under the workflow name is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_700_000,
    runAttempt: 2,
    runURL: 'https://github.com/wren/kite/actions/runs/50103700000',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: ['red-main/wren/kite/Main/push/2026-12-19T08:30:00.000Z/50103693619/1'],
    payload: workflowFailing.payload.parse(row),
  });

  expect(filings).toStrictEqual([]);
});

test('it files nothing for a later failure of a break while a bug of that break is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [
      'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    ],
    payload: workflowFailing.payload.parse({ ...row, runID: 50_103_700_000, runAttempt: 2 }),
  });

  expect(filings).toStrictEqual([]);
});

test('it files a bug with the new run key once the bug of that break is not live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [],
    payload: workflowFailing.payload.parse({ ...row, runID: 50_103_700_000, runAttempt: 2 }),
  });

  expect(filings).toMatchObject([
    {
      key: 'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103700000/2',
    },
  ]);
});

test('it files a bug for a scheduled break while a bug of the push break of the repo is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [
      'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    ],
    payload: workflowFailing.payload.parse({
      ...row,
      event: 'schedule',
      runID: 50_103_800_000,
    }),
  });

  expect(filings).toMatchObject([
    {
      key: 'red-main/wren/kite/.github/workflows/main.yml/schedule/2026-12-19T08:30:00.000Z/50103800000/1',
    },
  ]);
});

test('it files a bug for a failing host.yml while a bug of a main.yml break of the same push is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/host.yml',
    event: 'push',
    runID: 50_103_693_620,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693620',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const payload = workflowFailing.payload.parse(row);

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [
      'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    ],
    payload,
  });

  expect(filings).toStrictEqual([
    {
      key: 'red-main/wren/kite/.github/workflows/host.yml/push/2026-12-19T08:30:00.000Z/50103693620/1',
      type: 'bug',
      title: 'Host is failing in wren/kite',
      body: renderRedMainBody('Host', payload),
      fields: {
        repo: 'wren/kite',
        urgent: true,
        acceptance: [
          'The cause of each failed job is fixed or reverted, and the pull request shows the proof or says why only main can show it.',
        ],
        endsUnresolved: true,
      },
    },
  ]);
});

test('it files a bug for a new break while a bug of an earlier break is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: [
      'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    ],
    payload: workflowFailing.payload.parse({
      ...row,
      failingSince: '2026-12-19T09:45:00.000Z',
      runID: 50_103_900_000,
    }),
  });

  expect(filings).toMatchObject([
    {
      key: 'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T09:45:00.000Z/50103900000/1',
    },
  ]);
});

test('it files a bug for a push break after a scheduled break of the repo is live', () => {
  const ctx = setupTest();

  const row = {
    repository: 'wren/kite',
    workflowPath: '.github/workflows/main.yml',
    event: 'push',
    runID: 50_103_693_619,
    runAttempt: 1,
    runURL: 'https://github.com/wren/kite/actions/runs/50103693619',
    headSHA: 'a4c8d8436f1e2b7c9d0a1b2c3d4e5f6a7b8c9d0e',
    lastPassingSHA: 'f8d09579b0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
    failingSince: '2026-12-19T08:30:00.000Z',
  };

  const filings = ctx.file({
    at: '2026-12-19T10:00:00.000Z',
    live: ['red-main/wren/kite/.github/workflows/main.yml/schedule/2026-12-19T08:30:00.000Z/1/1'],
    payload: workflowFailing.payload.parse(row),
  });

  expect(filings).toMatchObject([
    {
      key: 'red-main/wren/kite/.github/workflows/main.yml/push/2026-12-19T08:30:00.000Z/50103693619/1',
    },
  ]);
});
