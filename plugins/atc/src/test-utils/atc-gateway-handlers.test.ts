import { expect, test } from 'bun:test';
import { connectGateway } from '@atcx/client/gateway';
import { GATEWAY_MAJOR_HEADER } from '@atcx/contract';
import { CONTRACT_MAJOR } from '@atcx/contract/light';
import {
  atcGatewayURL,
  seedAtcGrant,
  seedAtcSession,
  sentMessages,
} from './atc-gateway-handlers.ts';

function setupTest() {
  return {
    fleet: connectGateway({ url: atcGatewayURL, token: 'worker-token' }),

    // the client always sends its own major version, so this posts the call by hand
    sendSessionGet: (session: string, versionHeaders: Readonly<Record<string, string>>) =>
      fetch(`${atcGatewayURL}/rpc/session/get`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer worker-token',
          'content-type': 'application/json',
          ...versionHeaders,
        },
        body: JSON.stringify({ json: { session } }),
      }),
  };
}

test('it answers the first send of a message as queued', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['message'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.fleet.session.message({
    session: 'home.3c9a71d2.lead',
    text: 'The build passed.',
    idempotencyKey: 'build-1',
  });

  expect(answer).toStrictEqual({ message: 'message-1', status: 'queued' });
});

test('it refuses a message to a session whose process is gone', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['message', 'kill'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  const sent = ctx.fleet.session.message({
    session: 'home.3c9a71d2.lead',
    text: 'The build passed.',
    idempotencyKey: 'build-1',
  });

  await expect(sent).rejects.toMatchObject({
    code: 'session_dead',
    message: "session 'home.3c9a71d2.lead' has no live process",
    defined: true,
  });

  expect(sentMessages).toStrictEqual([]);
});

test('it answers outcome_unknown to a resend of a message it refused as session_dead', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'message'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  await Promise.allSettled([
    ctx.fleet.session.message({
      session: 'home.3c9a71d2.lead',
      text: 'hello',
      idempotencyKey: 'key-1',
    }),
  ]);

  const resent = ctx.fleet.session.message({
    session: 'home.3c9a71d2.lead',
    text: 'hello',
    idempotencyKey: 'key-1',
  });

  await expect(resent).rejects.toMatchObject({ code: 'outcome_unknown', defined: true });
});

test('it answers idempotency_conflict to another text under a key it refused as session_dead', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'message'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  await Promise.allSettled([
    ctx.fleet.session.message({
      session: 'home.3c9a71d2.lead',
      text: 'hello',
      idempotencyKey: 'key-1',
    }),
  ]);

  const resent = ctx.fleet.session.message({
    session: 'home.3c9a71d2.lead',
    text: 'goodbye',
    idempotencyKey: 'key-1',
  });

  await expect(resent).rejects.toMatchObject({ code: 'idempotency_conflict', defined: true });
});

test('it answers a held key after the process of its session is gone', async () => {
  const ctx = setupTest();

  const message = {
    session: 'home.3c9a71d2.lead',
    text: 'The build passed.',
    idempotencyKey: 'build-1',
  };

  seedAtcGrant({ token: 'worker-token', scopes: ['message', 'kill'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.message(message);
  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  const answer = await ctx.fleet.session.message(message);

  expect(answer).toStrictEqual({ message: 'message-1', status: 'queued' });
});

test('it answers a kill of a live session as stopping it', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  expect(answer).toStrictEqual({ stopped: true });
});

test('it answers a kill of an exited session as stopping nothing', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  const answer = await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  expect(answer).toStrictEqual({ stopped: false });
});

test('it refuses to forget a live session that the caller does not ask it to stop', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'read'] });
  seedAtcSession('home.3c9a71d2.lead');

  const forgotten = ctx.fleet.session.forget({ session: 'home.3c9a71d2.lead' });

  await expect(forgotten).rejects.toMatchObject({
    code: 'session_live',
    message: 'session home.3c9a71d2.lead is live; stop it before forgetting it',
    defined: true,
    data: { session: 'home.3c9a71d2.lead' },
  });

  const got = await ctx.fleet.session.get({ session: 'home.3c9a71d2.lead' });

  expect(got.session.alive).toBeTrue();
});

test.each([
  ['no request to stop it', {}],
  ['a request to stop it', { stop: true }],
])('it refuses to forget a pinned session with %s', async (_name, options) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'read'] });
  seedAtcSession('home.3c9a71d2.lead', { pinned: true });

  const forgotten = ctx.fleet.session.forget({ session: 'home.3c9a71d2.lead', ...options });

  await expect(forgotten).rejects.toMatchObject({
    code: 'session_pinned',
    defined: true,
    data: { session: 'home.3c9a71d2.lead' },
  });

  const got = await ctx.fleet.session.get({ session: 'home.3c9a71d2.lead' });

  expect(got.session).toMatchObject({ alive: true, pinned: true });
});

test('it forgets a live session that the caller asks it to stop', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'read'] });
  seedAtcSession('home.3c9a71d2.lead');

  const answer = await ctx.fleet.session.forget({ session: 'home.3c9a71d2.lead', stop: true });

  expect(answer).toStrictEqual({
    forgotten: true,
    destroyed: false,
    workspace: { outcome: 'none' },
  });

  const got = ctx.fleet.session.get({ session: 'home.3c9a71d2.lead' });

  await expect(got).rejects.toMatchObject({ code: 'no_such_session' });
});

test('it forgets an exited session with no request to stop it', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill', 'read'] });
  seedAtcSession('home.3c9a71d2.lead');

  await ctx.fleet.session.kill({ session: 'home.3c9a71d2.lead' });

  const answer = await ctx.fleet.session.forget({ session: 'home.3c9a71d2.lead' });

  expect(answer).toStrictEqual({
    forgotten: true,
    destroyed: false,
    workspace: { outcome: 'none' },
  });

  const got = ctx.fleet.session.get({ session: 'home.3c9a71d2.lead' });

  await expect(got).rejects.toMatchObject({ code: 'no_such_session' });
});

test('it sends an atc error with the status 500 as an error the procedure declares', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['read'] });

  const got = ctx.fleet.session.get({ session: 'home.3c9a71d2.gone' });

  await expect(got).rejects.toMatchObject({
    code: 'no_such_session',
    defined: true,
    cause: { response: { status: 500 } },
  });
});

test.each<[string, Record<string, string>]>([
  ['no major version', {}],
  ['another major version', { [GATEWAY_MAJOR_HEADER]: String(CONTRACT_MAJOR + 1) }],
  ['a major version that is no number', { [GATEWAY_MAJOR_HEADER]: 'ten' }],
])('it refuses a caller that sends %s', async (_name, versionHeaders) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['read'] });
  seedAtcSession('home.3c9a71d2.lead');

  const response = await ctx.sendSessionGet('home.3c9a71d2.lead', versionHeaders);
  const body: unknown = await response.json();

  expect({ status: response.status, body }).toStrictEqual({
    status: 500,
    body: {
      json: {
        defined: true,
        code: 'protocol_mismatch',
        message: `this gateway serves contract major ${CONTRACT_MAJOR}; send it as ${GATEWAY_MAJOR_HEADER}`,
        data: { gatewayMajor: CONTRACT_MAJOR },
      },
    },
  });
});
