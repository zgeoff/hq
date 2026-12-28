import { expect, test } from 'bun:test';
import type { Reading, StartRequest } from '@boxxy/model';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { review } from '../review.ts';
import { buildMockNoslopCall } from '../test-utils/build-mock-noslop-call.ts';
import { buildMockNoslopFinding } from '../test-utils/build-mock-noslop-finding.ts';
import { buildMockNoslopResult } from '../test-utils/build-mock-noslop-result.ts';
import { buildMockReviewStart } from '../test-utils/build-mock-review-start.ts';
import { createFakeImpHost } from '../test-utils/create-fake-imp-host.ts';
import { createFakeSpawn } from '../test-utils/create-fake-spawn.ts';
import { buildImpName } from './build-imp-name.ts';
import { createNoslopImpHost } from './create-noslop-imp-host.ts';

function setupTest() {
  const impd = createFakeImpHost();
  const noslop = createFakeSpawn();
  const clock = createFakeClock({ startMs: 1000 });
  const logs: string[] = [];

  const port = createNoslopImpHost(
    impd.host,
    {
      image: 'reviewer',
      repos: ['acme/kettle'],
      configRepos: ['acme/noslop-rules', 'acme/skills'],
      models: {
        codex: { secret: 'codex-login', paths: ['/backend-api/codex/**'] },
        claude: {
          secret: 'claude-login',
          paths: ['/v1/messages', '/v1/messages/count_tokens'],
        },
      },
      appEnv: { PATH: '/opt/noslop/bin', NOSLOP_GITHUB_APP_PRIVATE_KEY: 'app-key' },
    },
    {
      clock,
      spawn: noslop.spawn,
      log: (message) => {
        logs.push(message);
      },
    },
  );

  noslop.setExit('check', {
    stdout: JSON.stringify({ conclusion: 'success', title: 'No open findings.', open: [] }),
  });

  // the imp of `buildMockReviewStart`'s attempt
  const imp = `reviews/${buildImpName('attempt-1')}`;

  return {
    impd,
    noslop,
    clock,
    logs,
    port,
    imp,

    // starts an attempt, and answers with the command it runs in its imp
    startReview: async (request: StartRequest) => {
      const outcome = await port.start(request);

      const command = impd.commands.at(-1);

      invariant(outcome.kind === 'started' && command !== undefined, 'the review started');

      return command;
    },

    waitForEnd: (): Promise<Reading> =>
      waitFor(async () => {
        const reading = await port.read({ attemptId: 'attempt-1', session: 'attempt-1' });

        invariant(reading.kind !== 'going', 'the review is going');

        return reading;
      }),
  };
}

test('it passes a clean review, posted from the pod and checked from its input', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  const result = buildMockNoslopResult();

  command.end({ stdout: result });

  const reading = await ctx.waitForEnd();

  expect({ reading, calls: ctx.noslop.calls, removed: ctx.impd.removed }).toStrictEqual({
    reading: {
      kind: 'done',
      outcome: 'passed',
      value: { head: '2222222222222222222222222222222222222222' },
      usage: { kind: 'reported', models: [], cost: null },
    },
    calls: [
      {
        argv: ['noslop', 'post', expect.stringMatching(/\/result\.json$/u)],
        env: { PATH: '/opt/noslop/bin', NOSLOP_GITHUB_APP_PRIVATE_KEY: 'app-key' },
        file: result,
      },
      {
        argv: ['noslop', 'check', '--pr', '12', '--repo', 'acme/kettle', '--read-only', '--json'],
        env: { PATH: '/opt/noslop/bin', NOSLOP_GITHUB_APP_PRIVATE_KEY: 'app-key' },
        file: null,
      },
    ],
    removed: [ctx.imp],
  });
});

test('it asks for changes, with the usage the review spent', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({
    stdout: buildMockNoslopResult({
      calls: [
        buildMockNoslopCall({
          tokens: { input: 10, cachedInput: 4, cacheWrite: 2, output: 3 },
        }),
      ],
      findings: [buildMockNoslopFinding({ title: 'The lid opens early' })],
    }),
  });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({
    outcome: 'changes-requested',
    value: { findings: [expect.stringContaining('The lid opens early')] },
    usage: { models: [{ provider: 'openai', inputTokens: 14, outputTokens: 3 }] },
  });
});

test('it asks for changes when a clean review leaves an earlier finding open', async () => {
  const ctx = setupTest();

  ctx.noslop.setExit('check', {
    code: 1,
    stdout: JSON.stringify({
      conclusion: 'failure',
      title: '1 findings are open.',
      open: [{ id: 'aaaaaaaaaaaaaaaa', title: 'The lid opens early', reason: 'no disposition' }],
    }),
  });

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect(reading).toStrictEqual({
    kind: 'done',
    outcome: 'changes-requested',
    value: {
      head: '2222222222222222222222222222222222222222',
      findings: [
        'noslop still holds the finding aaaaaaaaaaaaaaaa open, "The lid opens early": no disposition. Reply in its thread on the pull request with an answer noslop takes.',
      ],
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});

test('it passes the head a review names when a push moved the pull request', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({
    stdout: buildMockNoslopResult({ head: '3333333333333333333333333333333333333333' }),
  });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({
    outcome: 'passed',
    value: { head: '3333333333333333333333333333333333333333' },
  });
});

test('it returns a review that loses impd, and spends no attempt on it', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  ctx.impd.failCalls('removeImp', 'unavailable', 'impd is away');
  command.drop('the connection to impd closed');

  const reading = await ctx.waitForEnd();

  expect(reading).toStrictEqual({
    kind: 'not-now',
    reason: 'the worker lost impd during the review: the connection to impd closed',
    usage: { kind: 'unavailable' },
  });
});

test('it reviews a repo named in another case than the configured one', async () => {
  const ctx = setupTest();
  const start = buildMockReviewStart();

  const input = {
    ...review.input.parse(start.input),
    pullRequest: { repo: 'acme/Kettle', number: 12 },
  };

  const command = await ctx.startReview({ ...start, input });

  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({ outcome: 'passed' });
});

test('it fails a result that names another pull request, and posts nothing', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({
    stdout: buildMockNoslopResult({ pullRequest: { owner: 'acme', repo: 'kettle', number: 13 } }),
  });

  const reading = await ctx.waitForEnd();

  expect({ reading, calls: ctx.noslop.calls, removed: ctx.impd.removed }).toMatchObject({
    reading: {
      outcome: 'failed',
      value: { reason: 'the result names the pull request acme/kettle#13, not acme/kettle#12' },
    },
    calls: [],
    removed: [ctx.imp],
  });
});

test('it fails a nonzero exit that printed a result, and posts nothing', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({ stdout: buildMockNoslopResult(), stderr: 'noslop: the reporter broke\n', code: 1 });

  const reading = await ctx.waitForEnd();

  expect({ reading, calls: ctx.noslop.calls, removed: ctx.impd.removed }).toMatchObject({
    reading: {
      outcome: 'failed',
      value: { reason: expect.stringContaining('noslop: the reporter broke') },
    },
    calls: [],
    removed: [ctx.imp],
  });
});

test.each([
  ['prints no result', { stdout: 'nothing' }, 'no review result it could read'],
  ['ends on a signal', { code: null, signal: 'SIGKILL' }, 'ended on the signal SIGKILL'],
])('it fails a review that %s, and removes its imp', async (_case, exit, reason) => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.end(exit);

  const reading = await ctx.waitForEnd();

  expect({ reading, calls: ctx.noslop.calls, removed: ctx.impd.removed }).toMatchObject({
    reading: { outcome: 'failed', value: { reason: expect.stringContaining(reason) } },
    calls: [],
    removed: [ctx.imp],
  });
});

test('it fails a review whose connection is lost, and removes its imp', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.drop('the connection to impd closed');

  const reading = await ctx.waitForEnd();

  expect({ reading, removed: ctx.impd.removed }).toMatchObject({
    reading: {
      outcome: 'failed',
      value: { reason: expect.stringContaining('the connection to impd closed') },
    },
    removed: [ctx.imp],
  });
});

test('it fails a review that prints more than 5 MiB, and removes its imp', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  command.writeStdout('k'.repeat(5 * 1024 * 1024 + 1));

  const reading = await ctx.waitForEnd();

  expect({ reading, isClosed: command.isClosed(), removed: ctx.impd.removed }).toMatchObject({
    reading: {
      outcome: 'failed',
      value: { reason: "noslop's review printed more than 5242880 bytes" },
    },
    isClosed: true,
    removed: [ctx.imp],
  });
});

test('it posts nothing for an attempt stopped before the post', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  const release = ctx.impd.holdCalls('removeImp');

  command.end({ stdout: buildMockNoslopResult() });

  // the worker now waits to remove the imp, before it posts
  const stopped = ctx.port.stop({ attemptId: 'attempt-1', session: 'attempt-1' });

  release();

  const answer = await stopped;

  await waitFor(() => {
    invariant(ctx.impd.removalsAsked.length === 3, 'the start, the stop and the run each asked');
  });

  const reading = await ctx.waitForEnd();

  expect({ answer, reading, calls: ctx.noslop.calls }).toStrictEqual({
    answer: 'stopped',
    reading: { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
    calls: [],
  });
});

test('it ends the command of a stopped attempt, and removes its imp', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  await ctx.port.stop({ attemptId: 'attempt-1', session: 'attempt-1' });

  expect({ isClosed: command.isClosed(), imps: [...ctx.impd.imps] }).toStrictEqual({
    isClosed: true,
    imps: [],
  });
});

test('it starts no command for an attempt stopped while its imp is created', async () => {
  const ctx = setupTest();
  const release = ctx.impd.holdCalls('createImp');
  const started = ctx.port.start(buildMockReviewStart());
  const stopped = ctx.port.stop({ attemptId: 'attempt-1', session: null });

  await stopped;

  release();

  const outcome = await started;

  expect({ outcome, commands: ctx.impd.commands, imps: [...ctx.impd.imps] }).toStrictEqual({
    outcome: { kind: 'refused', cause: 'other', reason: 'the attempt was stopped' },
    commands: [],
    imps: [],
  });
});

test('it fails a post that says a newer push replaced the review', async () => {
  const ctx = setupTest();

  ctx.noslop.setExit('post', {
    stdout:
      'noslop post: skipped the review of 222222222222, because a review of a newer push to acme/kettle#12 replaced it\n',
  });

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({
    outcome: 'failed',
    value: { reason: expect.stringContaining('a review of a newer push replaced') },
  });
});

test('it passes a post that skips a review another one already posted', async () => {
  const ctx = setupTest();

  ctx.noslop.setExit('post', {
    stdout:
      'noslop post: skipped the review of 222222222222, because another review already posted to acme/kettle#12; no finding is missing\n',
  });

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({ outcome: 'passed' });
});

test('it fails a post that exits nonzero, with its last error line', async () => {
  const ctx = setupTest();

  ctx.noslop.setExit('post', { code: 1, stderr: 'noslop: the result does not verify\n' });

  const command = await ctx.startReview(buildMockReviewStart());

  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect(reading).toMatchObject({
    outcome: 'failed',
    value: {
      reason: 'noslop post exited 1. Its last error line: noslop: the result does not verify',
    },
  });
});

test('it creates the imp with its limits, its grants and its command', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  expect({
    created: ctx.impd.created,
    grants: ctx.impd.grants.map((entry) => entry.grant),
    secretsRead: ctx.impd.secretsRead,
    argv: command.command.argv.slice(3),
  }).toStrictEqual({
    created: [
      {
        project: 'reviews',
        name: buildImpName('attempt-1'),
        image: 'reviewer',
        memoryMib: 2048,
        maxMemoryMib: 6144,
        backup: false,
        egress: 'none',
      },
    ],
    grants: [
      {
        secret: 'gh-read',
        repos: { owner: 'acme', names: ['kettle', 'noslop-rules', 'skills'] },
      },
      { secret: 'codex-login', paths: ['/backend-api/codex/**'] },
      { secret: 'claude-login', paths: ['/v1/messages', '/v1/messages/count_tokens'] },
    ],
    secretsRead: ['codex-login'],
    argv: [
      'noslop-imp',
      'acme/kettle',
      '--pr',
      '12',
      '--repo',
      'acme/kettle',
      '--report',
      'json',
      '--json',
    ],
  });
});

test('it sends nothing of the App to the imp', async () => {
  const ctx = setupTest();

  await ctx.startReview(buildMockReviewStart());

  expect(JSON.stringify([ctx.impd.commands, ctx.impd.created, ctx.impd.grants])).not.toInclude(
    'app-key',
  );
});

test('it starts the review when impd lists no account for Codex', async () => {
  const ctx = setupTest();

  ctx.impd.setAccount(null);

  const command = await ctx.startReview(buildMockReviewStart());

  expect(command.command.env).toStrictEqual({});
});

test('it starts nothing on a second start with the same attempt ID', async () => {
  const ctx = setupTest();

  const first = await ctx.port.start(buildMockReviewStart());
  const second = await ctx.port.start(buildMockReviewStart());

  expect({ second, commands: ctx.impd.commands.length }).toStrictEqual({
    second: first,
    commands: 1,
  });
});

test('it refuses a repo it does not review, and creates nothing', async () => {
  const ctx = setupTest();

  const outcome = await ctx.port.start(
    buildMockReviewStart({
      input: {
        pullRequest: { repo: 'acme/teapot', number: 3 },
        head: '2222222222222222222222222222222222222222',
        earlierHead: null,
        fixes: false,
      },
    }),
  );

  expect({ outcome, created: ctx.impd.created }).toStrictEqual({
    outcome: { kind: 'refused', cause: 'other', reason: 'the worker reviews no repo acme/teapot' },
    created: [],
  });
});

test.each<['readCodexAccount' | 'createImp' | 'grantSecret' | 'startCommand']>([
  ['readCodexAccount'],
  ['createImp'],
  ['grantSecret'],
  ['startCommand'],
])('it answers not-now when impd is out of reach at %s', async (method) => {
  const ctx = setupTest();

  ctx.impd.failCalls(method, 'unavailable', 'impd is away');

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect({ outcome, imps: [...ctx.impd.imps] }).toStrictEqual({
    outcome: { kind: 'refused', cause: 'not-now', reason: 'impd is away' },
    imps: [],
  });
});

test('it refuses, and removes the imp, when impd refuses a grant', async () => {
  const ctx = setupTest();

  ctx.impd.failCalls('grantSecret', 'refused', 'secret gh-read not found');

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect({ outcome, removed: ctx.impd.removed }).toStrictEqual({
    outcome: { kind: 'refused', cause: 'other', reason: 'secret gh-read not found' },
    removed: [ctx.imp],
  });
});

test('it forgets an attempt and removes its imp', async () => {
  const ctx = setupTest();

  await ctx.startReview(buildMockReviewStart());

  const answer = await ctx.port.forget({ attemptId: 'attempt-1', session: 'attempt-1' });
  const reading = await ctx.port.read({ attemptId: 'attempt-1', session: 'attempt-1' });

  expect({ answer, reading, imps: [...ctx.impd.imps] }).toStrictEqual({
    answer: 'forgotten',
    reading: { kind: 'gone' },
    imps: [],
  });
});

test('it reads an attempt it never started as gone', async () => {
  const ctx = setupTest();

  const reading = await ctx.port.read({ attemptId: 'attempt-9', session: null });

  expect(reading).toStrictEqual({ kind: 'gone' });
});

test('it marks the last activity of a review as its output arrives', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  ctx.clock.advance(5000);
  command.writeStdout('working');

  const lastActivityAt = await waitFor(async () => {
    const reading = await ctx.port.read({ attemptId: 'attempt-1', session: 'attempt-1' });

    invariant(reading.kind === 'going' && reading.lastActivityAt > 1000, 'no output yet');

    return reading.lastActivityAt;
  });

  expect(lastActivityAt).toBe(6000);
});

test('it sweeps at start and every 10 minutes, and spares a live attempt', async () => {
  const ctx = setupTest();

  await ctx.startReview(buildMockReviewStart());

  ctx.impd.addImp('reviews/rv-left-behind');
  ctx.impd.addImp('shop/web');

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the next sweep is not scheduled');
  });

  ctx.clock.advance(10 * 60 * 1000);

  await waitFor(() => {
    invariant(ctx.impd.removed.length === 1, 'the sweep has not removed the imp');
  });

  expect([...ctx.impd.imps].toSorted()).toStrictEqual([ctx.imp, 'shop/web']);
});

test('it removes the imps an earlier process left, at start', async () => {
  const impd = createFakeImpHost();

  impd.addImp('reviews/rv-earlier');

  createNoslopImpHost(
    impd.host,
    {
      image: 'reviewer',
      repos: [],
      configRepos: [],
      models: {
        codex: { secret: 'codex-login', paths: [] },
        claude: { secret: 'claude-login', paths: [] },
      },
      appEnv: {},
    },
    { clock: createFakeClock(), spawn: createFakeSpawn().spawn, log: () => {} },
  );

  await waitFor(() => {
    invariant(impd.imps.size === 0, 'the imp is still there');
  });

  expect(impd.removed).toStrictEqual(['reviews/rv-earlier']);
});

test('it stops an attempt whose removal impd refuses, and leaves the imp to the sweep', async () => {
  const ctx = setupTest();

  await ctx.startReview(buildMockReviewStart());

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the next sweep is not scheduled');
  });

  ctx.impd.failCalls('removeImp', 'refused', 'impd said no');

  const answer = await ctx.port.stop({ attemptId: 'attempt-1', session: 'attempt-1' });

  ctx.impd.restoreCalls('removeImp');
  ctx.clock.advance(10 * 60 * 1000);

  await waitFor(() => {
    invariant(ctx.impd.imps.size === 0, 'the sweep has not removed the imp');
  });

  expect({ answer, logs: ctx.logs }).toStrictEqual({
    answer: 'stopped',

    // the run's own removal, after the stop closes its command, logs the same line
    logs: expect.arrayContaining([`noslop-imp: could not remove the imp ${ctx.imp}: impd said no`]),
  });
});

test('it fails a forget whose removal impd refuses, and removes the imp when sent again', async () => {
  const ctx = setupTest();
  const attempt = { attemptId: 'attempt-1', session: 'attempt-1' };

  await ctx.startReview(buildMockReviewStart());

  ctx.impd.failCalls('removeImp', 'refused', 'impd said no');

  const refused = await toSettledResult(ctx.port.forget(attempt));

  ctx.impd.restoreCalls('removeImp');

  const resent = await ctx.port.forget(attempt);

  expect({ refused, resent, imps: [...ctx.impd.imps] }).toStrictEqual({
    refused: {
      status: 'rejected',
      reason: new Error(`could not remove the imp ${ctx.imp}: impd said no`),
    },
    resent: 'forgotten',
    imps: [],
  });
});

test('it logs an imp it could not remove at the end of a review', async () => {
  const ctx = setupTest();

  const command = await ctx.startReview(buildMockReviewStart());

  ctx.impd.failCalls('removeImp', 'unavailable', 'impd is away');
  command.end({ stdout: buildMockNoslopResult() });

  const reading = await ctx.waitForEnd();

  expect({ reading, logs: ctx.logs }).toMatchObject({
    reading: { outcome: 'passed' },
    logs: [`noslop-imp: could not remove the imp ${ctx.imp}: impd is away`],
  });
});

test('it logs a sweep that cannot list the imps', async () => {
  const ctx = setupTest();

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the next sweep is not scheduled');
  });

  ctx.impd.failCalls('listImps', 'unavailable', 'impd is away');
  ctx.clock.advance(10 * 60 * 1000);

  await waitFor(() => {
    invariant(ctx.logs.length > 0, 'the sweep has not logged');
  });

  expect(ctx.logs).toStrictEqual(['noslop-imp: could not list the imps to sweep: impd is away']);
});

test('it starts an attempt whose imp an earlier process left', async () => {
  const ctx = setupTest();

  // added before the first sweep reads the list, so the sweep meets the new attempt
  ctx.impd.addImp(ctx.imp);

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect({ outcome: outcome.kind, imps: [...ctx.impd.imps] }).toStrictEqual({
    outcome: 'started',
    imps: [ctx.imp],
  });
});

test('it spares an imp whose attempt starts while a sweep is removing another', async () => {
  const ctx = setupTest();

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the next sweep is not scheduled');
  });

  ctx.impd.addImp('reviews/rv-left-behind');
  ctx.impd.addImp(ctx.imp);

  const release = ctx.impd.holdCalls('removeImp');

  ctx.clock.advance(10 * 60 * 1000);

  await waitFor(() => {
    invariant(ctx.impd.removalsAsked.length === 1, 'the sweep has not asked for a removal');
  });

  // later removals answer at once, while the sweep's first one still waits
  ctx.impd.holdCalls('removeImp')();

  await ctx.startReview(buildMockReviewStart());

  release();

  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the sweep has not ended');
  });

  expect([...ctx.impd.imps]).toStrictEqual([ctx.imp]);
});

test('it keeps the imp of an attempt that starts while a sweep is removing the one it replaces', async () => {
  const ctx = setupTest();

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the next sweep is not scheduled');
  });

  ctx.impd.addImp(ctx.imp);

  const release = ctx.impd.holdCalls('removeImp');

  ctx.clock.advance(10 * 60 * 1000);

  await waitFor(() => {
    invariant(ctx.impd.removalsAsked.length === 1, 'the sweep has not asked for a removal');
  });

  // later removals answer at once, while the sweep's own still waits
  ctx.impd.holdCalls('removeImp')();

  await ctx.startReview(buildMockReviewStart());

  release();

  await waitFor(() => {
    invariant(ctx.clock.countPending() === 1, 'the sweep has not ended');
  });

  expect([...ctx.impd.imps]).toStrictEqual([ctx.imp]);
});

test('it fails a forget when the imp of a start still going stays, and removes it when sent again', async () => {
  const ctx = setupTest();
  const attempt = { attemptId: 'attempt-1', session: 'attempt-1' };
  const release = ctx.impd.holdCalls('createImp');
  const started = ctx.port.start(buildMockReviewStart());

  // the start asks for one removal before it creates the imp
  await waitFor(() => {
    invariant(ctx.impd.removalsAsked.length === 1, 'the start has not reached its create');
  });

  const forgotten = toSettledResult(ctx.port.forget(attempt));

  await waitFor(() => {
    invariant(ctx.impd.removalsAsked.length === 2, 'the forget has not asked for a removal');
  });

  ctx.impd.failCalls('removeImp', 'refused', 'impd said no');

  release();

  const refused = await forgotten;

  await started;

  ctx.impd.restoreCalls('removeImp');

  const resent = await ctx.port.forget(attempt);

  expect({ refused, resent, imps: [...ctx.impd.imps] }).toStrictEqual({
    refused: {
      status: 'rejected',
      reason: new Error(`could not remove the imp ${ctx.imp}: impd said no`),
    },
    resent: 'forgotten',
    imps: [],
  });
});
