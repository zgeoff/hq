import { expect, test } from 'bun:test';
import type { ProcessExit } from '@boxxy/kit/server';
import { buildMockNoslopCall } from '../test-utils/build-mock-noslop-call.ts';
import { buildMockNoslopCheckExit } from '../test-utils/build-mock-noslop-check-exit.ts';
import { buildMockNoslopFinding } from '../test-utils/build-mock-noslop-finding.ts';
import { buildMockNoslopResult } from '../test-utils/build-mock-noslop-result.ts';
import { parseNoslopReview, readNoslopOutcome } from './read-noslop-outcome.ts';

test.each<[string, ProcessExit, Awaited<ReturnType<typeof readNoslopOutcome>>]>([
  [
    'a review with no finding as passed, with each model its calls summed',
    {
      code: 0,
      stdout: buildMockNoslopResult({
        calls: [
          buildMockNoslopCall({
            adapter: 'codex',
            model: 'gpt-5.5',
            tokens: {
              input: 100,
              cachedInput: 400,
              cacheWrite: 20,
              output: 10,
            },
          }),
          buildMockNoslopCall({
            adapter: 'codex',
            model: 'gpt-5.5',
            tokens: { input: 50, cachedInput: 200, cacheWrite: 0, output: 5 },
          }),
          buildMockNoslopCall({
            adapter: 'claude',
            model: null,
            tokens: { input: 7, cachedInput: 0, cacheWrite: 3, output: 2 },
          }),
        ],
      }),
      stderr: '',
    },
    {
      result: { outcome: 'passed', value: { head: '2222222222222222222222222222222222222222' } },
      usage: {
        kind: 'reported',
        models: [
          {
            provider: 'openai',
            model: 'gpt-5.5',
            inputTokens: 750,
            outputTokens: 15,
            cacheReadInputTokens: 600,
            cacheWriteInputTokens: 20,
          },
          {
            provider: 'anthropic',
            model: 'unknown',
            inputTokens: 7,
            outputTokens: 2,
            cacheReadInputTokens: 0,
            cacheWriteInputTokens: 3,
          },
        ],
        cost: null,
      },
    },
  ],
  [
    'a finding and each fix that did not hold as changes-requested',
    {
      code: 0,
      stdout: buildMockNoslopResult({
        findings: [
          buildMockNoslopFinding({
            title: 'The boil time ignores the altitude',
            anchor: { path: 'src/boil.ts', startLine: 14, endLine: 16 },
          }),
        ],
        fixesOnly: true,
        fixChecks: [
          { findingID: 'bbbbbbbbbbbbbbbb', fixed: false, reason: 'The timer still rounds down.' },
          { findingID: 'cccccccccccccccc', fixed: true, reason: 'The lid check now runs first.' },
        ],
        unjudgedFixes: [{ findingID: 'dddddddddddddddd', reason: 'The file passes the limit.' }],
      }),
      stderr: '',
    },
    {
      result: {
        outcome: 'changes-requested',
        value: {
          head: '2222222222222222222222222222222222222222',
          findings: [
            'src/boil.ts:14 The boil time ignores the altitude',
            'The fix of finding bbbbbbbbbbbbbbbb does not hold: The timer still rounds down.',
            'noslop could not judge the fix of finding dddddddddddddddd: The file passes the limit.',
          ],
        },
      },
      usage: { kind: 'reported', models: [], cost: null },
    },
  ],
  [
    'a review with a failed model call as failed',
    {
      code: 0,
      stdout: buildMockNoslopResult({
        failedCalls: [{ id: 'call-2', lenses: ['correctness'], reason: 'The model timed out.' }],
      }),
      stderr: '',
    },
    {
      result: {
        outcome: 'failed',
        value: {
          reason:
            "noslop's review of 2222222222222222222222222222222222222222 is partial: call-2: The model timed out.",
        },
      },
      usage: { kind: 'reported', models: [], cost: null },
    },
  ],
  [
    'a review that its GitHub reporter failed to post as failed',
    {
      code: 1,
      stdout: buildMockNoslopResult(),
      stderr: 'the github reporter failed: GitHub answered 502\n',
    },
    {
      result: {
        outcome: 'failed',
        value: {
          reason:
            'noslop exited 1 after its review of 2222222222222222222222222222222222222222. Its last error line: the github reporter failed: GitHub answered 502',
        },
      },
      usage: { kind: 'reported', models: [], cost: null },
    },
  ],
])('it reads %s', async (_case, exit, expected) => {
  const outcome = await readNoslopOutcome(parseNoslopReview(exit.stdout), exit, () =>
    Promise.resolve(buildMockNoslopCheckExit()),
  );

  expect(outcome).toStrictEqual(expected);
});

test('it fails a run that printed no result, with its last error line and no usage', async () => {
  const outcome = await readNoslopOutcome(
    parseNoslopReview(''),
    { code: 1, stdout: '', stderr: 'reading the config\nerror: the App key is missing\n' },
    () => Promise.resolve(buildMockNoslopCheckExit()),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'failed',
      value: { reason: expect.stringContaining('noslop exited 1') },
    },
  });
});

test('it asks for changes on each finding the check holds open, with the reason, and names none twice', async () => {
  const stdout = buildMockNoslopResult({
    findings: [
      buildMockNoslopFinding({
        title: 'The boil time ignores the altitude',
        anchor: { path: 'src/boil.ts', startLine: 14, endLine: 16 },
      }),
    ],
    fixChecks: [
      { findingID: 'bbbbbbbbbbbbbbbb', fixed: false, reason: 'The timer still rounds down.' },
    ],
    unjudgedFixes: [{ findingID: 'cccccccccccccccc', reason: 'The file passes the limit.' }],
  });

  const check = buildMockNoslopCheckExit([
    {
      id: 'aaaaaaaaaaaaaaaa',
      title: 'The boil time ignores the altitude',
      reason: 'no disposition',
      answer: null,
    },
    {
      id: 'bbbbbbbbbbbbbbbb',
      title: 'The timer rounds down',
      reason: 'the re-review still finds it',
      answer: null,
    },
    {
      id: 'cccccccccccccccc',
      title: 'The lid opens early',
      reason: 'the fix check could not judge it',
      answer: null,
    },
    {
      id: 'dddddddddddddddd',
      title: 'The kettle boils dry',
      reason: 'only a repo admin gives accepted-risk',
      answer: null,
    },
  ]);

  const outcome = await readNoslopOutcome(
    parseNoslopReview(stdout),
    { code: 0, stdout, stderr: '' },
    () => Promise.resolve(check),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        head: '2222222222222222222222222222222222222222',
        findings: [
          'src/boil.ts:14 The boil time ignores the altitude',
          'The fix of finding bbbbbbbbbbbbbbbb does not hold: The timer still rounds down.',
          'noslop could not judge the fix of finding cccccccccccccccc: The file passes the limit.',
          'noslop still holds the finding dddddddddddddddd open, "The kettle boils dry": only a repo admin gives accepted-risk. Reply in its thread on the pull request with an answer noslop takes.',
        ],
      },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});

test("it ends each finding's line with the latest answer the check gives it", async () => {
  const stdout = buildMockNoslopResult({
    findings: [
      buildMockNoslopFinding({
        title: 'The boil time ignores the altitude',
        anchor: { path: 'src/boil.ts', startLine: 14, endLine: 16 },
      }),
    ],
    fixChecks: [
      { findingID: 'bbbbbbbbbbbbbbbb', fixed: false, reason: 'The timer still rounds down.' },
    ],
    unjudgedFixes: [{ findingID: 'dddddddddddddddd', reason: 'its fix call failed' }],
  });

  const check = buildMockNoslopCheckExit([
    {
      id: 'aaaaaaaaaaaaaaaa',
      title: 'The boil time ignores the altitude',
      reason: 'no re-check has accepted the reason yet',
      answer: { kind: 'not-a-defect', text: 'The kettle reports sea level only.' },
    },
    {
      id: 'bbbbbbbbbbbbbbbb',
      title: 'The timer rounds down',
      reason: 'the re-review still finds it',
      answer: { kind: 'fixed', text: '' },
    },
    {
      id: 'cccccccccccccccc',
      title: 'The lid check runs late',
      reason: 'only a repo admin accepts the risk of a security defect or a data loss',
      answer: { kind: 'accepted-risk', text: 'The lid is checked by hand.' },
    },
    {
      id: 'dddddddddddddddd',
      title: 'The lid opens early',
      reason: 'the fix check could not judge the commit abc1234: its fix call failed',
      answer: { kind: 'fixed', text: 'abc1234' },
    },
  ]);

  const outcome = await readNoslopOutcome(
    parseNoslopReview(stdout),
    { code: 0, stdout, stderr: '' },
    () => Promise.resolve(check),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        findings: [
          'src/boil.ts:14 The boil time ignores the altitude (latest answer, not-a-defect: The kettle reports sea level only.)',
          'The fix of finding bbbbbbbbbbbbbbbb does not hold: The timer still rounds down. (latest answer, fixed)',
          'noslop could not judge the fix of finding dddddddddddddddd: its fix call failed (latest answer, fixed: abc1234)',
          'noslop still holds the finding cccccccccccccccc open, "The lid check runs late": only a repo admin accepts the risk of a security defect or a data loss. Reply in its thread on the pull request with an answer noslop takes. (latest answer, accepted-risk: The lid is checked by hand.)',
        ],
        head: '2222222222222222222222222222222222222222',
      },
    },
    usage: {
      cost: null,
      kind: 'reported',
      models: [],
    },
  });
});

test('it keeps each finding on one line when noslop gives text of several lines', async () => {
  const stdout = buildMockNoslopResult({
    fixChecks: [
      {
        findingID: 'bbbbbbbbbbbbbbbb',
        fixed: false,
        reason: 'The timer rounds down.\nSo does it.',
        answer: { kind: 'not-a-defect', value: 'The valve opens at 20 kPa.' },
      },
    ],
  });

  const check = buildMockNoslopCheckExit([
    {
      id: 'bbbbbbbbbbbbbbbb',
      title: 'The timer rounds down',
      reason: 'a re-check did not accept the reason: post a new reason, or fix the code',
      answer: {
        kind: 'not-a-defect',
        text: 'The valve opens at 20 kPa.\r\rThe log\u{2028}shows it.',
      },
    },
  ]);

  const outcome = await readNoslopOutcome(
    parseNoslopReview(stdout),
    { code: 0, stdout, stderr: '' },
    () => Promise.resolve(check),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        head: '2222222222222222222222222222222222222222',
        findings: [
          'noslop did not accept the reason on finding bbbbbbbbbbbbbbbb: The timer rounds down. So does it. (latest answer, not-a-defect: The valve opens at 20 kPa. The log shows it.)',
        ],
      },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});

test.each([
  ['a null answer', null],
  ['an answer with no text', { kind: 'fixed' }],
])("it leaves a finding's line as it is when the check gives %s", async (_case, answer) => {
  const open = [
    { id: 'aaaaaaaaaaaaaaaa', title: 'The lid check runs late', reason: 'no disposition', answer },
  ];

  const check = {
    code: 1,
    stdout: JSON.stringify({ conclusion: 'failure', title: '1 findings are open.', open }),
    stderr: '',
  };

  const outcome = await readNoslopOutcome(
    parseNoslopReview(buildMockNoslopResult()),
    { code: 0, stdout: buildMockNoslopResult(), stderr: '' },
    () => Promise.resolve(check),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        findings: [
          'noslop still holds the finding aaaaaaaaaaaaaaaa open, "The lid check runs late": no disposition. Reply in its thread on the pull request with an answer noslop takes.',
        ],
        head: '2222222222222222222222222222222222222222',
      },
    },
    usage: {
      cost: null,
      kind: 'reported',
      models: [],
    },
  });
});

test('it names a refused or unjudged reason as a reason, not as a fix', async () => {
  const stdout = buildMockNoslopResult({
    fixChecks: [
      {
        findingID: 'aaaaaaaaaaaaaaaa',
        fixed: false,
        reason: 'The valve has no interlock.',
        answer: { kind: 'not-a-defect', value: 'The valve is interlocked.' },
      },
    ],
    unjudgedFixes: [
      {
        findingID: 'bbbbbbbbbbbbbbbb',
        reason: 'its fix call failed',
        answer: { kind: 'accepted-risk', value: 'The lid is checked by hand.' },
      },
    ],
  });

  const outcome = await readNoslopOutcome(
    parseNoslopReview(stdout),
    { code: 0, stdout, stderr: '' },
    () => Promise.resolve(buildMockNoslopCheckExit()),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        head: '2222222222222222222222222222222222222222',
        findings: [
          'noslop did not accept the reason on finding aaaaaaaaaaaaaaaa: The valve has no interlock.',
          'noslop could not judge the reason on finding bbbbbbbbbbbbbbbb: its fix call failed',
        ],
      },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});

test('it passes a fixes-only run that had no answer to check, at the head it read', async () => {
  const stdout = buildMockNoslopResult({ fixesOnly: true, fixChecks: [] });

  const outcome = await readNoslopOutcome(
    parseNoslopReview(stdout),
    { code: 0, stdout, stderr: '' },
    () => Promise.resolve(buildMockNoslopCheckExit()),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'passed',
      value: {
        head: '2222222222222222222222222222222222222222',
      },
    },
    usage: {
      cost: null,
      kind: 'reported',
      models: [],
    },
  });
});

test('it asks for changes with the title of a check that fails with no open finding', async () => {
  const check = {
    code: 1,
    stdout: JSON.stringify({
      conclusion: 'failure',
      title: '1 finding comments hold a marker noslop cannot read.',
      summary: '',
      open: [],
    }),
    stderr: '',
  };

  const outcome = await readNoslopOutcome(
    parseNoslopReview(buildMockNoslopResult()),
    { code: 0, stdout: buildMockNoslopResult(), stderr: '' },
    () => Promise.resolve(check),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        head: '2222222222222222222222222222222222222222',
        findings: ["noslop's check fails: 1 finding comments hold a marker noslop cannot read."],
      },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});

test('it fails a review whose check printed no result, with the last error line', async () => {
  const outcome = await readNoslopOutcome(
    parseNoslopReview(buildMockNoslopResult()),
    { code: 0, stdout: buildMockNoslopResult(), stderr: '' },
    () => Promise.resolve({ code: 1, stdout: '', stderr: 'error: GitHub answered 502\n' }),
  );

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'failed',
      value: { reason: expect.stringContaining('error: GitHub answered 502') },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});
