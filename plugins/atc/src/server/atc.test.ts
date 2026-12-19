import { expect, jest, onTestFinished, test } from 'bun:test';
import type { Delivery } from '@boxxy/kit/server';
import { HttpResponse, http } from 'msw';
import { network } from '../../../../mocks/network.ts';
import {
  atcGatewayURL,
  refuseAtcCall,
  seedAtcGrant,
  seedAtcSession,
  sentMessages,
} from '../test-utils/atc-gateway-handlers.ts';
import { atc } from './atc.ts';

function setupTest() {
  const server = atc({
    url: atcGatewayURL,
    token: 'reporter-token',
    skillsRoot: '/srv/skills',
    githubToken: 'github-token',
    repos: ['acme/notes'],
    fetch,
  });

  const reporter = server.reporters['atc-message'];

  return {
    deliver: (delivery: Delivery, settings: unknown) => reporter?.deliver(delivery, settings),
  };
}

test('it sends an item.held fact to the named session as one message with the commands that act on it', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.deliver(
    {
      kind: 'fact',
      fact: {
        sequence: 41,
        type: 'item.held',
        item: 'bug-7',
        at: '2026-12-01T09:00:00.000Z',
        version: 'v-abc',
        try: false,
        reason: 'The build ran out of attempts.',
        key: 'build/1',
      },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'delivered' });

  expect(sentMessages).toStrictEqual([
    {
      token: 'reporter-token',
      session: 'home.3c9a71d2.lead',
      idempotencyKey: 'boxxy-report-41-home.3c9a71d2.lead',
      text: [
        'boxxy held the item bug-7: The build ran out of attempts.',
        'Retry it: boxxy run retry --item bug-7 --key build/1',
        'Edit it: boxxy item edit --item bug-7 [--title <string>] [--body <string>] [--fields <json>]',
        'Close it: boxxy item close --item bug-7 --reason <string>',
      ].join('\n'),
    },
  ]);
});

test('it posts one message for a delivery sent twice with the same sequence', async () => {
  const ctx = setupTest();

  const delivery: Delivery = {
    kind: 'report',
    sequence: 12,
    item: 'idea-3',
    itemType: 'idea',
    key: 'question/1',
    report: 'question',
    value: { question: 'Which cache should it use?', reply: 'answer' },
  };

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.deliver(delivery, { session: 'home.3c9a71d2.lead' });

  const answer = await ctx.deliver(delivery, { session: 'home.3c9a71d2.lead' });

  expect(answer).toStrictEqual({ kind: 'delivered' });

  expect(sentMessages).toStrictEqual([
    {
      token: 'reporter-token',
      session: 'home.3c9a71d2.lead',
      idempotencyKey: 'boxxy-report-12-home.3c9a71d2.lead',
      text: [
        'boxxy sent the report question about the idea item idea-3.',
        'question: Which cache should it use?',
        'Answer it: boxxy item send --item idea-3 --message answer --value <json>',
      ].join('\n'),
    },
  ]);
});

test('it posts a delivery that two bindings send to two sessions once to each session', async () => {
  const ctx = setupTest();

  const delivery: Delivery = {
    kind: 'report',
    sequence: 12,
    item: 'idea-3',
    itemType: 'idea',
    key: 'question/1',
    report: 'question',
    value: { question: 'Which cache should it use?', reply: 'answer' },
  };

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');
  seedAtcSession('home.3c9a71d2.triage');

  await ctx.deliver(delivery, { session: 'home.3c9a71d2.lead' });

  const answer = await ctx.deliver(delivery, { session: 'home.3c9a71d2.triage' });

  expect(answer).toStrictEqual({ kind: 'delivered' });

  expect(sentMessages).toStrictEqual([
    {
      token: 'reporter-token',
      session: 'home.3c9a71d2.lead',
      idempotencyKey: 'boxxy-report-12-home.3c9a71d2.lead',
      text: expect.any(String),
    },
    {
      token: 'reporter-token',
      session: 'home.3c9a71d2.triage',
      idempotencyKey: 'boxxy-report-12-home.3c9a71d2.triage',
      text: expect.any(String),
    },
  ]);
});

test('it refuses a delivery to a session named without its daemon and incarnation', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'lead' },
  );

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'atc answered no_such_session' });
});

test('it refuses a delivery to a session atc does not list', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.gone' },
  );

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'atc answered no_such_session' });
  expect(sentMessages).toStrictEqual([]);
});

test('it refuses a delivery when the grant lacks the message scope', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['read'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'atc answered insufficient_scope' });
  expect(sentMessages).toStrictEqual([]);
});

test.each<[Parameters<typeof refuseAtcCall>[1], 'retry' | 'refused']>([
  ['daemon_unavailable', 'retry'],
  ['connection_lost', 'retry'],
  ['timeout', 'retry'],
  ['no_such_session', 'refused'],
  ['session_dead', 'refused'],
  ['bad_args', 'refused'],
])('it answers %s with %s', async (code, kind) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');
  refuseAtcCall('session.message', code);

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind, reason: `atc answered ${code}` });
});

test('it sends again under a new key when atc answers outcome_unknown, and answers delivered', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');
  refuseAtcCall('session.message', 'outcome_unknown');

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'delivered' });
  expect(sentMessages).toHaveLength(1);

  expect(sentMessages[0]?.idempotencyKey).toMatch(
    /^boxxy-report-5-home\.3c9a71d2\.lead:r[0-9a-f]{8}$/u,
  );
});

test('it answers retry when the send under a new key also answers outcome_unknown', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');
  refuseAtcCall('session.message', 'outcome_unknown');
  refuseAtcCall('session.message', 'outcome_unknown');

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'retry', reason: 'atc answered outcome_unknown' });
  expect(sentMessages).toStrictEqual([]);
});

test('it refuses a delivery when the gateway refuses the token', async () => {
  const ctx = setupTest();

  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'atc answered UNAUTHORIZED' });
});

test('it answers retry when a proxy in front of the gateway answers 503', async () => {
  const ctx = setupTest();

  network.use(
    http.post(`${atcGatewayURL}/rpc/session/message`, () =>
      HttpResponse.text('Service Unavailable', { status: 503 }),
    ),
  );

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'retry', reason: expect.stringMatching(/^atc answered /u) });
});

test('it answers retry when the gateway is unreachable', async () => {
  const ctx = setupTest();

  network.use(http.post(`${atcGatewayURL}/rpc/session/message`, () => HttpResponse.error()));

  const answer = await ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({
    kind: 'retry',
    reason: expect.stringMatching(/^atc's gateway sent no answer: /u),
  });
});

test('it answers retry when the gateway gives no answer in 30 seconds', async () => {
  const ctx = setupTest();

  jest.useFakeTimers();

  onTestFinished(() => jest.useRealTimers());

  network.use(
    http.post(`${atcGatewayURL}/rpc/session/message`, () => new Promise<never>(() => {})),
  );

  const answering = ctx.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  jest.advanceTimersByTime(30_000);

  const answer = await answering;

  expect(answer).toStrictEqual({
    kind: 'retry',
    reason: "atc's gateway sent no answer: Error: no answer in 30 s",
  });
});

test('it sends a message to the gateway through the fetch in its config', async () => {
  seedAtcGrant({ token: 'reporter-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');

  network.use(
    http.post(`${atcGatewayURL}/rpc/session/message`, (info) =>
      info.request.headers.get('x-sent-by') === 'config-fetch'
        ? undefined
        : HttpResponse.text('Service Unavailable', { status: 503 }),
    ),
  );

  const server = atc({
    url: atcGatewayURL,
    token: 'reporter-token',
    skillsRoot: '/srv/skills',
    githubToken: 'github-token',
    repos: ['acme/notes'],
    fetch: Object.assign(
      (input: string | URL | Request, init?: RequestInit) => {
        const request =
          input instanceof Request ? new Request(input, init) : new Request(input.toString(), init);

        request.headers.set('x-sent-by', 'config-fetch');

        return fetch(request);
      },
      { preconnect: fetch.preconnect },
    ),
  });

  const answer = await server.reporters['atc-message']?.deliver(
    {
      kind: 'report',
      sequence: 5,
      item: 'idea-3',
      itemType: 'idea',
      key: 'question/1',
      report: 'question',
      value: { question: 'Which cache should it use?', reply: 'answer' },
    },
    { session: 'home.3c9a71d2.lead' },
  );

  expect(answer).toStrictEqual({ kind: 'delivered' });
});
