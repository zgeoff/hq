import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { buildSentBackRounds } from '../test-utils/build-sent-back-rounds.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { buildBugFlow } from './build-bug-flow.ts';
import { buildChoreFlow } from './build-chore-flow.ts';
import { buildFeatureFlow } from './build-feature-flow.ts';

test("it ends the item with the builder's reason when the first build ends blocked", async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'blocked', {
    cause: 'missing-evidence',
    reason: 'Main passes again, and nothing is left to fix.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build blocked: missing-evidence',
        reason: 'Main passes again, and nothing is left to fix.',
        pullRequest: null,
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it names the pull request and the open findings when a later build ends blocked', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'blocked', {
      cause: 'refused-action',
      reason: 'The push was refused.',
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build blocked: refused-action',
        reason: 'The push was refused.',
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: ['Escape the titles.'],
      },
    },
    awaits: [],
  });
});

test('it ends the item when the build names a pull request in another repo', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'built', {
    pullRequest: { repo: 'example/billing', number: 31 },
    head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
    evidence: [],
    openItems: [],
    unusual: null,
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build named a pull request in another repo',
        reason: null,
        pullRequest: { repo: 'example/billing', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it still sends the build back while the cause has rounds left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'chore',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildSentBackRounds(buildHistory(buildChoreFlow), [1, 2, 3]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({ intents: evaluation.intents, verdict: evaluation.verdict }).toStrictEqual({
    intents: [
      expect.objectContaining({
        kind: 'start',
        key: 'build/4',
        state: 'wanted',
        input: expect.objectContaining({ findings: ['Escape the titles, round 3.'] }),
      }),
    ],
    verdict: { kind: 'waiting' },
  });
});

test('it ends the item with the findings still open when review runs out of rounds', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'chore',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildSentBackRounds(buildHistory(buildChoreFlow), [1, 2, 3, 4]);

  const evaluation = await evaluate({ flow: buildChoreFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'rounds used up: review',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: ['Escape the titles, round 4.'],
      },
    },
    awaits: [],
  });
});

test('it ends the item when the merge runs out of rounds', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = [1, 2, 3, 4].reduce((rounds, round) => {
    const head = String(round).padStart(40, 'a');

    return rounds
      .done('build', `build/${round}`, 'built', {
        pullRequest: { repo: 'example/notes', number: 31 },
        head,
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', `review/${round}`, 'passed', { head })
      .done('changedPaths', `changed-paths/example/notes/31/${head}`, 'listed', {
        head,
        paths: ['src/export.ts'],
        truncated: false,
      })
      .done('merge', `merge/${head}/${round}`, 'repair', {
        cause: 'checks-red',
        failed: ['ci / test'],
      });
  }, buildHistory(buildBugFlow));

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'rounds used up: repair',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: ['These required checks failed at the head: ci / test. Fix each one, then push.'],
      },
    },
    awaits: [],
  });
});

test.each([
  {
    name: 'an owner-held path changed',
    paths: ['src/export.ts', 'README.md'],
    truncated: false,
    reason: 'owner-held paths changed: README.md',
  },
  {
    name: 'GitHub cut the list of changed paths short',
    paths: ['src/export.ts'],
    truncated: true,
    reason: 'GitHub cut the list of changed paths short',
  },
])('it ends the item without a merge or a report when $name', async (row) => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: [...row.paths],
        truncated: row.truncated,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'go-ahead needed',
        reason: row.reason,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it never merges on a go-ahead that someone sent', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const sent = await loadHistoryWithSenders(buildBugFlow, item, [
    {
      name: 'goAhead',
      value: {
        pullRequest: { repo: 'example/notes', number: 31 },
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        decision: 'merge',
        findings: [],
      },
      by: 'owner',
    },
  ]);

  const history = sent
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', paths: ['README.md'], truncated: false },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'go-ahead needed',
        reason: 'owner-held paths changed: README.md',
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it ends the item with the reason the merge was refused', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/1', 'refused', {
      reason: 'The App may not change a workflow.',
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'merge refused: The App may not change a workflow.',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it ends the item when review read a head the build did not push', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'review or changed-paths failed',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it ends the item when the build has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .failed('build', 'build/1')
    .failed('build', 'build/1', 'timed-out');

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [expect.objectContaining({ kind: 'start', key: 'build/1', state: 'used-up' })],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: { cause: 'budget used up: build/1', reason: null, pullRequest: null, findings: [] },
    },
    awaits: [],
  });
});

test('it ends the item with the findings not yet re-checked when the review has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/2', 'failed', { reason: 'noslop exited 1' })
    .done('review', 'review/2', 'failed', { reason: 'noslop exited 1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        paths: ['src/export.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [expect.objectContaining({ kind: 'start', key: 'review/2', state: 'used-up' })],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'budget used up: review/2',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: ['Escape the titles.'],
      },
    },
    awaits: [],
  });
});

test('it ends the item with the findings of the review when changed-paths has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'failed',
      { reason: 'GitHub answered 502' },
    )
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'failed',
      { reason: 'GitHub answered 502' },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      expect.objectContaining({
        kind: 'start',
        key: 'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        state: 'used-up',
      }),
    ],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause:
          'budget used up: changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: ['Escape the titles.'],
      },
    },
    awaits: [],
  });
});

test('it ends the item with no findings when a merge after a repair has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/2', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2/2', 'stalled', {
      pending: ['ci / test'],
    })
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2/2', 'stalled', {
      pending: ['ci / test'],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [
      expect.objectContaining({
        kind: 'start',
        key: 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2/2',
        state: 'used-up',
      }),
    ],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'budget used up: merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2/2',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it ends the item when a person cancels its run', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow).cancelled('build', 'build/1');

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: { cause: 'run cancelled: build/1', reason: null, pullRequest: null, findings: [] },
    },
    awaits: [],
  });
});

test('it merges a fix that needs nobody', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'passed', { head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('merge', 'merge/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/1', 'merged', {
      commit: 'e5f6a7be5f6a7be5f6a7be5f6a7be5f6a7be5f6a',
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({ intents: [], verdict: { kind: 'end', reason: 'merged' }, awaits: [] });
});

test('it ends the item in place of a request for an attended design', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true, designMode: 'attended' },
  };

  const history = buildHistory(buildBugFlow);

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: { cause: 'attended design wanted', reason: null, pullRequest: null, findings: [] },
    },
    awaits: [],
  });
});

test('it ends the item when its design ends blocked', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildFeatureFlow).done('design', 'design', 'blocked', {
    reason: 'The export format is undecided.',
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildFeatureFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: { cause: 'design blocked', reason: null, pullRequest: null, findings: [] },
    },
    awaits: [],
  });
});

test('it names the pull request that a blocked first build worked on', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow).done('build', 'build/1', 'blocked', {
    cause: 'refused-action',
    reason: 'The push was refused.',
    pullRequest: { repo: 'example/notes', number: 31 },
    friction: [],
  });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build blocked: refused-action',
        reason: 'The push was refused.',
        pullRequest: { repo: 'example/notes', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it leaves out the findings of the earlier pull request when a blocked build names another one', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'blocked', {
      cause: 'refused-action',
      reason: 'The push was refused.',
      pullRequest: { repo: 'example/notes', number: 32 },
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build blocked: refused-action',
        reason: 'The push was refused.',
        pullRequest: { repo: 'example/notes', number: 32 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it leaves out the findings of the earlier pull request when the review of its replacement has no attempts left', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/notes', number: 32 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/2', 'failed', { reason: 'noslop exited 1' })
    .done('review', 'review/2', 'failed', { reason: 'noslop exited 1' })
    .done(
      'changedPaths',
      'changed-paths/example/notes/32/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
        paths: ['src/export.ts'],
        truncated: false,
      },
    );

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [expect.objectContaining({ kind: 'start', key: 'review/2', state: 'used-up' })],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'budget used up: review/2',
        reason: null,
        pullRequest: { repo: 'example/notes', number: 32 },
        findings: [],
      },
    },
    awaits: [],
  });
});

test('it leaves out the findings of the earlier pull request when the next build names one in another repo', async () => {
  const item = {
    key: 'red-main/example/notes/Main/push/2026-12-19T08:30:00.000Z/501/1',
    type: 'bug',
    title: 'Main is failing in example/notes',
    body: 'Main failed on push.',
    fields: { repo: 'example/notes', acceptance: [], endsUnresolved: true },
  };

  const history = buildHistory(buildBugFlow)
    .done('build', 'build/1', 'built', {
      pullRequest: { repo: 'example/notes', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    })
    .done('review', 'review/1', 'changes-requested', {
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      findings: ['Escape the titles.'],
    })
    .done(
      'changedPaths',
      'changed-paths/example/notes/31/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
      'listed',
      {
        head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1',
        paths: ['src/export.ts'],
        truncated: false,
      },
    )
    .done('build', 'build/2', 'built', {
      pullRequest: { repo: 'example/billing', number: 31 },
      head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2',
      evidence: [],
      openItems: [],
      unusual: null,
      friction: [],
    });

  const evaluation = await evaluate({ flow: buildBugFlow, item, history });

  expect({
    intents: evaluation.intents,
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
  }).toStrictEqual({
    intents: [],
    verdict: {
      kind: 'end',
      reason: 'unresolved',
      value: {
        cause: 'build named a pull request in another repo',
        reason: null,
        pullRequest: { repo: 'example/billing', number: 31 },
        findings: [],
      },
    },
    awaits: [],
  });
});
