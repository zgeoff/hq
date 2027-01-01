import { expect, test } from 'bun:test';
import { buildHistory, evaluate } from '@boxxy/testing';
import { chore } from '../item-types/chore.ts';
import { loadHistoryWithSenders } from '../test-utils/load-history-with-senders.ts';
import { alertReviewFlow } from './alert-review-flow.ts';

function setupTest() {
  return {
    item: {
      key: 'alert-review/2026-12',
      type: 'alert-review',
      title: 'Review the alerts of 2026-12',
      body: 'The alerts of 2026-12, as Grafana and boxxy count them.\n',
      fields: { repo: 'zgeoff/cloud', month: '2026-12' },
    },
  };
}

test('it asks Stu for the count of alerts he brought the owner in the month, and waits', async () => {
  const ctx = setupTest();

  const evaluation = await evaluate({
    flow: alertReviewFlow,
    item: ctx.item,
    history: buildHistory(alertReviewFlow),
  });

  expect(evaluation).toStrictEqual({
    intents: [
      {
        kind: 'report',
        key: 'question/1',
        report: 'question',
        value: {
          question:
            'How many alerts did you bring the owner in 2026-12, by your atc message history? Answer with the count and the alert names.',
          reply: 'answer',
        },
      },
    ],
    verdict: { kind: 'waiting' },
    reads: ['question/1'],
    awaits: ['answer'],
    faults: [],
  });
});

test("it files the review's work as a chore in the rules' repo with Stu's count, and ends", async () => {
  const ctx = setupTest();

  const history = await loadHistoryWithSenders(alertReviewFlow, ctx.item, [
    { name: 'answer', value: { answer: '1: DiskFull on 2026-12-10' }, by: 'lead-agent' },
  ]);

  const evaluation = await evaluate({ flow: alertReviewFlow, item: ctx.item, history });

  const filed = evaluation.intents.find((intent) => intent.kind === 'file');

  expect({ verdict: evaluation.verdict, faults: evaluation.faults }).toStrictEqual({
    verdict: { kind: 'end', reason: 'filed' },
    faults: [],
  });

  const filing = filed?.kind === 'file' ? filed.filing : null;

  expect(filing?.fields).toStrictEqual({
    repo: 'zgeoff/cloud',
    tell: false,
    designMode: 'agent',
    acceptance: [
      'Each rule that this review and the one before it both found firing with nobody acting is rewritten or deleted, and the pull request cites the counts of both reviews for it.',
      'Each rule whose silence was renewed is rewritten or deleted, and the pull request names the silence.',
    ],
    waitsFor: [],
    rollout: null,
    endsUnresolved: true,
  });

  expect(filed).toMatchObject({
    kind: 'file',
    key: 'alert-review/2026-12/chore',
    filing: { type: 'chore', title: 'Review the alerts of 2026-12' },
  });

  expect(filing?.body).toContain(
    'Alerts Stu brought the owner in 2026-12, by his own count: 1: DiskFull on 2026-12-10',
  );

  expect(chore.schema.safeParse(filing?.fields).success).toBe(true);
});

test('it skips an answer from a caller that is neither the owner nor his lead agent', async () => {
  const ctx = setupTest();

  const history = await loadHistoryWithSenders(alertReviewFlow, ctx.item, [
    { name: 'answer', value: { answer: '0' }, by: 'fixture' },
  ]);

  const evaluation = await evaluate({ flow: alertReviewFlow, item: ctx.item, history });

  expect({ verdict: evaluation.verdict, awaits: evaluation.awaits }).toStrictEqual({
    verdict: { kind: 'waiting' },
    awaits: ['answer'],
  });
});

test('it keeps waiting and files nothing on a blank answer', async () => {
  const ctx = setupTest();

  const history = await loadHistoryWithSenders(alertReviewFlow, ctx.item, [
    { name: 'answer', value: { answer: '   ' }, by: 'lead-agent' },
  ]);

  const evaluation = await evaluate({ flow: alertReviewFlow, item: ctx.item, history });

  expect({
    verdict: evaluation.verdict,
    awaits: evaluation.awaits,
    files: evaluation.intents.filter((intent) => intent.kind === 'file'),
  }).toStrictEqual({ verdict: { kind: 'waiting' }, awaits: ['answer'], files: [] });
});

test('it refuses a blank answer at the schema boxxy checks each message against', () => {
  expect({
    blank: alertReviewFlow.receives?.answer.safeParse({ answer: '   ' }).success,
    counted: alertReviewFlow.receives?.answer.safeParse({ answer: '0' }).success,
  }).toStrictEqual({ blank: false, counted: true });
});
