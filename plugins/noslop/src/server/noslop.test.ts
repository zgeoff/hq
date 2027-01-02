import { expect, onTestFinished, test } from 'bun:test';
import { TEST_TOKEN, createReadyImp, startTestImpd } from '@impz/testing';
import type { TestExec } from '@impz/testing';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { network } from '../../../../mocks/network.ts';
import { buildFailedOperationAnswer } from '../test-utils/build-failed-operation-answer.ts';
import { buildMockNoslopResult } from '../test-utils/build-mock-noslop-result.ts';
import { buildMockReviewStart } from '../test-utils/build-mock-review-start.ts';
import { createFakeSpawn } from '../test-utils/create-fake-spawn.ts';
import { buildImpName } from './build-imp-name.ts';
import { createImpzImpHost } from './create-impz-imp-host.ts';
import { noslop } from './noslop.ts';

// A real impd on stand-ins, holding the three secrets an install grants. GitHub and the token
// endpoint that impd checks them against answer on the mock network.
async function setupTest() {
  const execs: TestExec[] = [];
  const review = Promise.withResolvers<string>();

  const impd = await startTestImpd({
    guest: {
      exec: async (run) => {
        execs.push(run);

        const printed = await review.promise;

        run.stdout.write(printed);

        return { code: 0 };
      },
    },
  });

  onTestFinished(impd.stop);

  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: 'account-kettle' } };

  network.use(
    http.get('https://api.github.com/app', () => HttpResponse.json({ id: 41, slug: 'reader' })),
    http.post('https://auth.example.com/token', () =>
      HttpResponse.json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`,
      }),
    ),
  );

  const keys = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );

  const exported = await crypto.subtle.exportKey('pkcs8', keys.privateKey);

  const der = Buffer.from(exported);

  await impd.seedImage('reviewer');

  await impd.client.secrets.add({
    kind: 'github-app',
    name: 'gh-read',
    githubApp: { clientID: 'Iv1.reader', permissions: { contents: 'read' } },
    value: `-----BEGIN PRIVATE KEY-----\n${der.toString('base64')}\n-----END PRIVATE KEY-----\n`,
  });

  await impd.client.secrets.add({
    kind: 'oauth',
    name: 'codex-login',
    rules: [{ host: 'chatgpt.com', header: 'authorization', scheme: 'bearer' }],
    oauth: { tokenUrl: 'https://auth.example.com/token', clientID: 'codex' },
    value: 'refresh-0',
  });

  await impd.client.secrets.add({
    kind: 'static',
    name: 'claude-login',
    rules: [{ host: 'api.anthropic.com', header: 'authorization', scheme: 'bearer' }],
    env: ['CLAUDE_CODE_OAUTH_TOKEN'],
    value: 'setup-token',
  });

  const spawn = createFakeSpawn();
  const clock = createFakeClock();

  spawn.setExit('check', {
    stdout: JSON.stringify({ conclusion: 'success', title: 'No open findings.', open: [] }),
  });

  const plugin = noslop(
    {
      impd: { url: impd.url, token: TEST_TOKEN },
      image: 'reviewer',
      repos: ['acme/kettle'],
      configRepos: ['acme/noslop-rules'],
      models: {
        codex: { secret: 'codex-login', paths: ['/backend-api/codex/**'] },
        claude: { secret: 'claude-login', paths: ['/v1/messages'] },
      },
      appEnv: { PATH: '/opt/noslop/bin', NOSLOP_GITHUB_APP_PRIVATE_KEY: 'app-key' },
    },
    { clock, fetch, spawn: spawn.spawn, log: () => {} },
  );

  // the first sweep has ended once it schedules the next
  await waitFor(() => {
    invariant(clock.delays.includes(10 * 60 * 1000), 'the first sweep has not ended');
  });

  return { impd, execs, review, clock, spawn, port: plugin.hosts['noslop-imp'] };
}

test('it runs a review in an imp through impd, then removes the imp', async () => {
  const ctx = await setupTest();

  const attempt = { attemptId: 'attempt-1', session: 'attempt-1' };

  const outcome = await ctx.port.start(buildMockReviewStart());

  await waitFor(() => {
    invariant(ctx.execs.length === 1, 'the command has not reached the imp');
  });

  ctx.review.resolve(buildMockNoslopResult());

  const reading = await waitFor(async () => {
    const read = await ctx.port.read(attempt);

    invariant(read.kind !== 'going', 'the review is going');

    return read;
  });

  const inputs = Map.groupBy(ctx.impd.calls, (call) => call.procedure);

  const remaining = await ctx.impd.client.imps.list();

  expect({
    outcome: outcome.kind,
    reading,
    create: inputs.get('imps/create')?.map((call) => call.input),
    grants: inputs.get('grants/add')?.map((call) => call.input),
    remaining,
  }).toMatchObject({
    outcome: 'started',
    reading: { kind: 'done', outcome: 'passed' },
    create: [
      {
        name: buildImpName('attempt-1'),
        project: 'reviews',
        image: 'reviewer',
        memoryMib: 2048,
        maxMemoryMib: 3072,
        backup: false,
        policy: { mode: 'none', allow: [] },
      },
    ],
    grants: [
      {
        secret: 'gh-read',
        scope: { kind: 'github-app', owner: 'acme', repositories: ['kettle', 'noslop-rules'] },
      },
      { secret: 'codex-login', filter: { paths: ['/backend-api/codex/**'] } },
      { secret: 'claude-login', filter: { paths: ['/v1/messages'] } },
    ],
    remaining: [],
  });
});

test('it gives the imp the account impd lists, and nothing of the App', async () => {
  const ctx = await setupTest();

  await ctx.port.start(buildMockReviewStart());

  await waitFor(() => {
    invariant(ctx.execs.length === 1, 'the command has not reached the imp');
  });

  const env = ctx.execs[0]?.env ?? {};
  const auth: unknown = JSON.parse(env['NOSLOP_CODEX_AUTH'] ?? 'null');

  ctx.review.resolve('');

  expect({
    auth,
    isKeySent: JSON.stringify([env, ctx.execs[0]?.argv, ctx.impd.requests]).includes('app-key'),
  }).toMatchObject({
    auth: { tokens: { account_id: 'account-kettle' } },
    isKeySent: false,
  });
});

test('it answers not-now when impd refuses for capacity', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('imps/create', {
    code: 'RAM_BUDGET_EXCEEDED',
    status: 503,
    data: { budgetMib: 1024 },
  });

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect(outcome).toMatchObject({ kind: 'refused', cause: 'not-now' });
});

test('it answers not-now when a create gets no answer', async () => {
  const ctx = await setupTest();

  ctx.impd.stall('imps/create');

  const started = ctx.port.start(buildMockReviewStart());

  await waitFor(() => {
    invariant(
      ctx.impd.requests.some((request) => request.path.includes('imps/create')),
      'the create has not reached impd',
    );
  });

  ctx.clock.advance(120_000);

  const outcome = await started;

  expect(outcome).toMatchObject({ kind: 'refused', cause: 'not-now' });
});

test('it answers not-now when impd is unreachable', async () => {
  const ctx = await setupTest();

  ctx.impd.dropConnections();

  await ctx.impd.stop();

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect(outcome).toMatchObject({ kind: 'refused', cause: 'not-now' });
});

test('it refuses the attempt when impd refuses the create', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('imps/create', {
    code: 'NOT_FOUND',
    status: 404,
    data: { kind: 'image', name: 'reviewer' },
  });

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect(outcome).toMatchObject({ kind: 'refused', cause: 'other' });
});

test('it ends the command of a stopped attempt, and removes its imp through impd', async () => {
  const ctx = await setupTest();

  await ctx.port.start(buildMockReviewStart());
  await ctx.port.stop({ attemptId: 'attempt-1', session: 'attempt-1' });

  ctx.review.resolve('');

  const imps = await ctx.impd.client.imps.list();

  expect({ imps, calls: ctx.spawn.calls }).toStrictEqual({ imps: [], calls: [] });
});

test.each([
  ['POLICY_NOT_IN_FORCE', 'not-now'],
  ['CREATE_FAILED', 'other'],
] as const)('it refuses an attempt whose create ends in %s as %s', async (code, cause) => {
  const ctx = await setupTest();

  ctx.impd.fail(
    'operations/wait',
    buildFailedOperationAnswer('imp.create', { code, message: 'The imp did not boot.' }),
  );

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect(outcome).toStrictEqual({
    kind: 'refused',
    cause,
    reason: expect.stringContaining('The imp did not boot.'),
  });
});

test('it answers a removal only once impd has ended it', async () => {
  const ctx = await setupTest();

  const ended = Promise.withResolvers<void>();
  const answered: string[] = [];

  // withholds what impd answers about the end of the removal
  const readHeld = async (...args: Parameters<typeof fetch>) => {
    const answer = await fetch(...args);

    if (answer.url.endsWith('/operations/wait')) {
      answered.push(answer.url);

      await ended.promise;
    }

    return answer;
  };

  const host = createImpzImpHost(
    { url: ctx.impd.url, token: TEST_TOKEN },
    { clock: ctx.clock, fetch: Object.assign(readHeld, { preconnect: fetch.preconnect }) },
  );

  await createReadyImp(ctx.impd.client, { name: 'rv-1', project: 'reviews', image: 'reviewer' });

  const removing = host.removeImp('reviews/rv-1');

  await waitFor(() => {
    invariant(answered.length > 0, 'the removal is not waited for');
  });

  const before = Bun.peek.status(removing);

  ended.resolve();

  const removal = await removing;
  const imps = await ctx.impd.client.imps.list();

  expect({ before, removal, imps }).toStrictEqual({
    before: 'pending',
    removal: { kind: 'done', value: null },
    imps: [],
  });
});

test.each([
  ['REMOVE_FAILED', { kind: 'refused', reason: 'The removal ended.' }],
  ['DISK_FULL', { kind: 'unavailable', reason: 'The removal ended.' }],
  ['NOT_FOUND', { kind: 'done', value: null }],
] as const)('it reads the end of a removal that fails with %s', async (code, outcome) => {
  const ctx = await setupTest();

  const host = createImpzImpHost(
    { url: ctx.impd.url, token: TEST_TOKEN },
    { clock: ctx.clock, fetch },
  );

  await createReadyImp(ctx.impd.client, { name: 'rv-1', project: 'reviews', image: 'reviewer' });

  ctx.impd.fail(
    'operations/wait',
    buildFailedOperationAnswer('imp.remove', { code, message: 'The removal ended.' }),
  );

  const removal = await host.removeImp('reviews/rv-1');

  expect(removal).toStrictEqual(outcome);
});

test('it answers that impd is unavailable when a removal does not end in 30 seconds', async () => {
  const ctx = await setupTest();

  const host = createImpzImpHost(
    { url: ctx.impd.url, token: TEST_TOKEN },
    { clock: ctx.clock, fetch },
  );

  await createReadyImp(ctx.impd.client, { name: 'rv-1', project: 'reviews', image: 'reviewer' });

  const countWaits = () =>
    ctx.impd.calls.filter((call) => call.procedure === 'operations/wait').length;

  const waitsBefore = countWaits();

  ctx.impd.stall('operations/wait');

  const removing = host.removeImp('reviews/rv-1');

  await waitFor(() => {
    invariant(countWaits() > waitsBefore, 'the removal is not waited for');
  });

  ctx.clock.advance(30_000);

  const removal = await removing;

  expect(removal).toStrictEqual({
    kind: 'unavailable',
    reason: 'impd did not answer within 30000 ms',
  });
});

test.each([
  [
    'the operation',
    {
      json: {
        defined: true,
        code: 'NOT_FOUND',
        message: 'missing',
        data: { kind: 'operation', name: 'op-1' },
      },
    },
  ],
  ['the route', { error: 'route not found' }],
] as const)('it never calls an imp removed when a 404 names %s', async (_missing, body) => {
  const ctx = await setupTest();

  const host = createImpzImpHost(
    { url: ctx.impd.url, token: TEST_TOKEN },
    { clock: ctx.clock, fetch },
  );

  await createReadyImp(ctx.impd.client, { name: 'rv-1', project: 'reviews', image: 'reviewer' });

  ctx.impd.fail('operations/wait', { status: 404, body });

  const removal = await host.removeImp('reviews/rv-1');

  expect(removal).toStrictEqual({ kind: 'refused', reason: expect.any(String) });
});

test('it sweeps the reviews project only', async () => {
  const ctx = await setupTest();

  await createReadyImp(ctx.impd.client, {
    name: 'rv-left',
    project: 'reviews',
    image: 'reviewer',
  });

  await createReadyImp(ctx.impd.client, {
    name: 'web',
    project: 'shop',
    image: 'reviewer',
  });

  ctx.clock.advance(10 * 60 * 1000);

  const names = await waitFor(async () => {
    const imps = await ctx.impd.client.imps.list();

    invariant(imps.length === 1, 'the sweep has not removed the imp');

    return imps.map((imp) => imp.name);
  });

  expect(names).toStrictEqual(['web']);
});

test('it ends a review that prints more than 5 MiB, and removes its imp through impd', async () => {
  const ctx = await setupTest();

  await ctx.port.start(buildMockReviewStart());

  ctx.review.resolve('k'.repeat(5 * 1024 * 1024 + 1));

  const reading = await waitFor(async () => {
    const read = await ctx.port.read({ attemptId: 'attempt-1', session: 'attempt-1' });

    invariant(read.kind !== 'going', 'the review is going');

    return read;
  });

  const imps = await ctx.impd.client.imps.list();

  expect({ reading, imps }).toMatchObject({
    reading: {
      outcome: 'failed',
      value: { reason: "noslop's review printed more than 5242880 bytes" },
    },
    imps: [],
  });
});

test('it starts an attempt whose imp an earlier process left in impd', async () => {
  const ctx = await setupTest();

  await createReadyImp(ctx.impd.client, {
    name: buildImpName('attempt-1'),
    project: 'reviews',
    image: 'reviewer',
  });

  const outcome = await ctx.port.start(buildMockReviewStart());

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'attempt-1',
    recorded: { repo: 'acme/kettle', imp: buildImpName('attempt-1') },
  });
});

test('it counts an imp that another has replaced as removed, and keeps the other', async () => {
  const ctx = await setupTest();

  const host = createImpzImpHost(
    { url: ctx.impd.url, token: TEST_TOKEN },
    { clock: ctx.clock, fetch },
  );

  await createReadyImp(ctx.impd.client, {
    name: 'rv-1',
    project: 'reviews',
    image: 'reviewer',
  });

  const removal = await host.removeImp('reviews/rv-1', '00000000-0000-4000-8000-000000000000');
  const imps = await ctx.impd.client.imps.list();

  expect({ removal, names: imps.map((imp) => imp.name) }).toStrictEqual({
    removal: { kind: 'done', value: null },
    names: ['rv-1'],
  });
});
