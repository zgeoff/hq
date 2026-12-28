import { expect, test } from 'bun:test';
import type { TurnEnd } from '@atcx/contract';
import type { Reading, StartOutcome, StartRequest } from '@boxxy/model';
import { http } from 'msw';
import { github, network } from '../../../../mocks/network.ts';
import {
  atcGatewayURL,
  endAtcTurn,
  hideAtcTurn,
  hideAtcWorkspace,
  loseAtcReply,
  refuseAtcCall,
  removeAtcSession,
  seedAtcGrant,
  seedAtcRepo,
  spawnRequests,
} from '../test-utils/atc-gateway-handlers.ts';
import { buildMockStartRequest } from '../test-utils/build-mock-start-request.ts';
import { buildMockTurnUsage } from '../test-utils/build-mock-turn-usage.ts';
import { atc } from './atc.ts';

function setupTest() {
  const port = atc({
    url: atcGatewayURL,
    token: 'worker-token',
    skillsRoot: '/srv/skills',
    githubToken: 'github-token',
    repos: ['acme/notes'],
    fetch,
  }).hosts['atc-session'];

  return {
    start: (request: StartRequest) => port.start(request),
    read: (attemptId: string, session: string | null) => port.read({ attemptId, session }),
    stop: (attemptId: string, session: string | null) => port.stop({ attemptId, session }),
    forget: (attemptId: string, session: string | null) => port.forget({ attemptId, session }),
  };
}

test("it spawns a headless session named for the step and item, on the recipe's agent and target at the repo's default branch, and records the commit atc checked out", async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill', 'message'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', private: true, defaultBranch: 'master' });
  github.collaborators.seed({ repo: 'acme/notes', login: 'mira', permission: 'read' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { master: '1111111111111111111111111111111111111111' },
  });

  const request = buildMockStartRequest();

  const outcome = await ctx.start(request);

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'stand-in.5e1f00d2.s1#1',
    recorded: {
      repo: 'acme/notes',
      startCommit: '1111111111111111111111111111111111111111',
      sessionId: 'stand-in.5e1f00d2.s1',
      turn: '1',
      imp: 'imp-1',
    },
  });

  expect(spawnRequests).toStrictEqual([
    {
      session: 'stand-in.5e1f00d2.s1',
      name: 'triage idea-12',
      agent: 'boxxy-triage',
      daemon: undefined,
      target: 'imp',
      model: 'claude-opus-5-5',
      effort: 'medium',
      prompt:
        'Triage Refuse empty note titles in acme/notes: {"repo":"acme/notes","title":"Refuse empty note titles"}',
      skills: ['/srv/skills/0123456789abcdef0123456789abcdef01234567/skills/work-items'],
      tools: ['Read', 'Grep'],
      outputSchema: request.outcomes,
      workspace: { kind: 'git', url: 'https://github.com/acme/notes.git', ref: 'master' },
      idempotencyKey: 'att-triage-1',
    },
  ]);

  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});

test('it spawns on the daemon the recipe names', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  const outcome = await ctx.start(
    buildMockStartRequest({
      settings: {
        agent: 'boxxy-triage',
        daemon: 'attic',
        target: 'imp',
        model: 'claude-opus-5-5',
        effort: 'medium',
        prompt: 'prompts/triage.md',
        skills: [],
        tools: ['Read'],
      },
    }),
  );

  expect(outcome).toMatchObject({
    session: 'attic.5e1f00d2.s1#1',
    recorded: { sessionId: 'attic.5e1f00d2.s1' },
  });
});

test('it spawns a rerun at the start commit its earlier run recorded', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });
  seedAtcRepo({ url: 'https://github.com/acme/notes.git', branches: {} });

  const outcome = await ctx.start(
    buildMockStartRequest({
      try: { id: 'try-4' },
      rerun: { startCommit: '2222222222222222222222222222222222222222' },
    }),
  );

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'stand-in.5e1f00d2.s1#1',
    recorded: {
      repo: 'acme/notes',
      startCommit: '2222222222222222222222222222222222222222',
      sessionId: 'stand-in.5e1f00d2.s1',
      turn: '1',
      imp: 'imp-1',
    },
  });

  expect(spawnRequests[0]?.workspace).toStrictEqual({
    kind: 'git',
    url: 'https://github.com/acme/notes.git',
    sha: '2222222222222222222222222222222222222222',
  });
});

test("it adds the try's branch rule after the prompt on a try", async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest({ try: { id: 'try-4' } }));

  expect(spawnRequests[0]?.prompt).toBe(
    [
      'Triage Refuse empty note titles in acme/notes: {"repo":"acme/notes","title":"Refuse empty note titles"}',
      '',
      'This run is on the try try-4. Push only to branches under try/try-4/, and open each pull request as a draft labelled try.',
    ].join('\n'),
  );
});

test('it answers a start sent again under the same attempt with the session and turn of the first send', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  const outcome = await ctx.start(buildMockStartRequest());

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'stand-in.5e1f00d2.s1#1',
    recorded: expect.objectContaining({ sessionId: 'stand-in.5e1f00d2.s1', turn: '1' }),
  });

  expect(spawnRequests).toHaveLength(1);
});

test('it answers unknown on outcome_unknown, and the attempt reads gone so dispatch starts it again under the same key', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  refuseAtcCall('session.spawn', 'outcome_unknown');

  const first = await ctx.start(buildMockStartRequest());
  const reading = await ctx.read('att-triage-1', null);
  const second = await ctx.start(buildMockStartRequest());

  expect({ first, reading, second }).toStrictEqual({
    first: { kind: 'unknown', reason: 'atc answered outcome_unknown' },
    reading: { kind: 'gone' },
    second: expect.objectContaining({ kind: 'started', session: 'stand-in.5e1f00d2.s1#1' }),
  });
});

test('it answers unknown when atc starts the session and the reply is lost, and the resend answers the session the first send started', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  loseAtcReply('session.spawn', 'connection_lost');

  const first = await ctx.start(buildMockStartRequest());
  const reading = await ctx.read('att-triage-1', null);
  const second = await ctx.start(buildMockStartRequest());

  expect({ first, reading, second, spawns: spawnRequests.length }).toStrictEqual({
    first: { kind: 'unknown', reason: 'atc answered connection_lost' },
    reading: { kind: 'gone' },
    second: expect.objectContaining({ kind: 'started', session: 'stand-in.5e1f00d2.s1#1' }),
    spawns: 1,
  });
});

test('it stops a session that atc started with no turn, and refuses the start', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  hideAtcTurn();

  const outcome = await ctx.start(buildMockStartRequest());
  const reading = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect({ outcome, reading }).toStrictEqual({
    outcome: {
      kind: 'refused',
      cause: 'other',
      reason: 'atc started the session stand-in.5e1f00d2.s1 with no turn',
    },
    reading: { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
  });
});

test('it stops a session that atc started with no checked-out commit, and refuses the start', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  hideAtcWorkspace('stand-in.5e1f00d2.s1');

  const outcome = await ctx.start(buildMockStartRequest());
  const reading = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect({ outcome, reading }).toStrictEqual({
    outcome: {
      kind: 'refused',
      cause: 'other',
      reason: 'atc started the session stand-in.5e1f00d2.s1 with no checked-out commit',
    },
    reading: { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
  });
});

test.each<[Parameters<typeof refuseAtcCall>[1], StartOutcome]>([
  [
    'target_unavailable',
    { kind: 'refused', cause: 'not-now', reason: 'atc answered target_unavailable' },
  ],
  [
    'host_unavailable',
    { kind: 'refused', cause: 'not-now', reason: 'atc answered host_unavailable' },
  ],
  [
    'broker_not_ready',
    { kind: 'refused', cause: 'not-now', reason: 'atc answered broker_not_ready' },
  ],
  [
    'github_unavailable',
    { kind: 'refused', cause: 'not-now', reason: 'atc answered github_unavailable' },
  ],
  ['clone_failed', { kind: 'refused', cause: 'not-now', reason: 'atc answered clone_failed' }],
  ['daemon_unavailable', { kind: 'unknown', reason: 'atc answered daemon_unavailable' }],
  ['connection_lost', { kind: 'unknown', reason: 'atc answered connection_lost' }],
  ['timeout', { kind: 'unknown', reason: 'atc answered timeout' }],
  ['outcome_unknown', { kind: 'unknown', reason: 'atc answered outcome_unknown' }],
  ['unknown_target', { kind: 'refused', cause: 'other', reason: 'atc answered unknown_target' }],
  [
    'unsupported_operation',
    { kind: 'refused', cause: 'other', reason: 'atc answered unsupported_operation' },
  ],
  [
    'credential_missing',
    { kind: 'refused', cause: 'other', reason: 'atc answered credential_missing' },
  ],
  [
    'auth_grant_missing',
    { kind: 'refused', cause: 'other', reason: 'atc answered auth_grant_missing' },
  ],
])('it answers a spawn that atc refuses with %s as atc answered it', async (code, outcome) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  refuseAtcCall('session.spawn', code);

  const answer = await ctx.start(buildMockStartRequest());

  expect(answer).toStrictEqual(outcome);
});

test.each<[string, number, Record<string, string>, StartOutcome]>([
  [
    'an outage',
    503,
    {},
    {
      kind: 'refused',
      cause: 'not-now',
      reason: 'Error: GitHub answered 503 to GET /repos/acme/notes',
    },
  ],
  [
    'a rate limit',
    403,
    { 'x-ratelimit-remaining': '0' },
    {
      kind: 'refused',
      cause: 'not-now',
      reason: 'Error: GitHub answered 403 to GET /repos/acme/notes',
    },
  ],
  [
    'a denial of the repo',
    403,
    { 'x-ratelimit-remaining': '4999' },
    {
      kind: 'refused',
      cause: 'other',
      reason: "the worker's GitHub token can't read acme/notes",
    },
  ],
])(
  'it answers a start when GitHub gives %s for the repo',
  async (_name, status, headers, outcome) => {
    const ctx = setupTest();

    network.use(
      http.get(
        'https://api.github.com/repos/acme/notes',
        () => new Response(null, { status, headers }),
      ),
    );

    const answer = await ctx.start(buildMockStartRequest());

    expect(answer).toStrictEqual(outcome);
  },
);

test('it refuses a run whose repo GitHub does not find', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });

  const answer = await ctx.start(buildMockStartRequest());

  expect(answer).toStrictEqual({
    kind: 'refused',
    cause: 'other',
    reason: "the worker's GitHub token can't read acme/notes",
  });

  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});

test('it refuses a run that names no repo', async () => {
  const ctx = setupTest();

  const outcome = await ctx.start(
    buildMockStartRequest({ context: { item: 'idea-12', title: 'A title', fields: {} } }),
  );

  expect(outcome).toStrictEqual({
    kind: 'refused',
    cause: 'other',
    reason: 'the run names no repo',
  });
});

test.each<[string, StartRequest['continues']]>([
  ['a fresh start', null],
  ['a continue', { attemptId: 'att-triage-0', session: 'stand-in.5e1f00d2.s1#1' }],
])(
  "it refuses %s in a repo outside the deployment's repos, before it calls GitHub or atc",
  async (_case, continues) => {
    const ctx = setupTest();
    const requests: string[] = [];

    seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

    seedAtcRepo({
      url: 'https://github.com/other-org/pty.git',
      branches: { main: '1111111111111111111111111111111111111111' },
    });

    network.use(
      http.all('*', (info) => {
        requests.push(`${info.request.method} ${info.request.url}`);
      }),
    );

    const outcome = await ctx.start(
      buildMockStartRequest({
        continues,
        context: { item: 'idea-12', title: 'Fix the pty', fields: { repo: 'other-org/pty' } },
      }),
    );

    expect({ outcome, requests }).toStrictEqual({
      outcome: {
        kind: 'refused',
        cause: 'other',
        reason:
          "the repo other-org/pty is not one of the deployment's repos; add it to the deployment's repo list to build there",
      },
      requests: [],
    });
  },
);

test('it refuses a recipe that names skills when the deployment names no skills source', async () => {
  const ctx = setupTest();

  const outcome = await ctx.start(buildMockStartRequest({ pluginSettings: null }));

  expect(outcome).toStrictEqual({
    kind: 'refused',
    cause: 'other',
    reason: "the recipe names skills, and the deployment's settings name no skills source",
  });
});

test('it submits a continue as the next turn of the session it continues', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'result',
    result: '',
    output: {},
    usage: buildMockTurnUsage(),
  });

  const outcome = await ctx.start(
    buildMockStartRequest({
      attemptId: 'att-triage-2',
      continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
    }),
  );

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'stand-in.5e1f00d2.s1#2',
    recorded: {
      repo: 'acme/notes',
      startCommit: '1111111111111111111111111111111111111111',
      sessionId: 'stand-in.5e1f00d2.s1',
      turn: '2',
      imp: 'imp-1',
    },
  });

  expect(spawnRequests).toHaveLength(1);
  expect(github.requests.filter((sent) => sent.method !== 'GET')).toStrictEqual([]);
});

test('it answers unknown when a submit reaches atc and the reply is lost, and the resend answers the turn the first send started', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'result',
    result: '',
    output: {},
    usage: buildMockTurnUsage(),
  });

  loseAtcReply('session.submit', 'timeout');

  const continuing = buildMockStartRequest({
    attemptId: 'att-triage-2',
    continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
  });

  const first = await ctx.start(continuing);
  const second = await ctx.start(continuing);

  expect({ first, second }).toStrictEqual({
    first: { kind: 'unknown', reason: 'atc answered timeout' },
    second: expect.objectContaining({ kind: 'started', session: 'stand-in.5e1f00d2.s1#2' }),
  });
});

test('it answers unknown when a submit started a turn and the read of its commit times out', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'result',
    result: '',
    output: {},
    usage: buildMockTurnUsage(),
  });

  refuseAtcCall('session.get', 'timeout');

  const continuing = buildMockStartRequest({
    attemptId: 'att-triage-2',
    continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
  });

  const first = await ctx.start(continuing);
  const second = await ctx.start(continuing);

  expect({ first, second }).toStrictEqual({
    first: { kind: 'unknown', reason: 'atc answered timeout' },
    second: expect.objectContaining({ kind: 'started', session: 'stand-in.5e1f00d2.s1#2' }),
  });
});

test('it refuses the start when the session a submit reached is gone before the worker reads its commit', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'result',
    result: '',
    output: {},
    usage: buildMockTurnUsage(),
  });

  refuseAtcCall('session.get', 'no_such_session');
  refuseAtcCall('session.kill', 'no_such_session');

  const outcome = await ctx.start(
    buildMockStartRequest({
      attemptId: 'att-triage-2',
      continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
    }),
  );

  expect(outcome).toStrictEqual({
    kind: 'refused',
    cause: 'other',
    reason: 'atc answered no_such_session',
  });
});

test('it stops the turn a submit started and refuses the start when atc refuses the read of its commit', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'result',
    result: '',
    output: {},
    usage: buildMockTurnUsage(),
  });

  refuseAtcCall('session.get', 'unknown_target');

  const outcome = await ctx.start(
    buildMockStartRequest({
      attemptId: 'att-triage-2',
      continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
    }),
  );

  const reading = await ctx.read('att-triage-2', 'stand-in.5e1f00d2.s1#2');

  expect({ outcome, reading }).toStrictEqual({
    outcome: { kind: 'refused', cause: 'other', reason: 'atc answered unknown_target' },
    reading: { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
  });
});

test.each<[string, () => void, string]>([
  ['no turn', hideAtcTurn, 'but answered the submit with no turn'],
  [
    'no checked-out commit',
    () => {
      hideAtcWorkspace('stand-in.5e1f00d2.s1');
    },
    'with no checked-out commit',
  ],
])(
  'it stops the session and refuses the start when atc answers a submit with %s',
  async (_lack, hide, reason) => {
    const ctx = setupTest();

    seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

    github.tokens.seed({ token: 'github-token', user: 'mira' });
    github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

    seedAtcRepo({
      url: 'https://github.com/acme/notes.git',
      branches: { main: '1111111111111111111111111111111111111111' },
    });

    await ctx.start(buildMockStartRequest());

    endAtcTurn('att-triage-1', {
      kind: 'result',
      result: '',
      output: {},
      usage: buildMockTurnUsage(),
    });

    hide();

    const outcome = await ctx.start(
      buildMockStartRequest({
        attemptId: 'att-triage-2',
        continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
      }),
    );

    const reading = await ctx.read('att-triage-2', 'stand-in.5e1f00d2.s1#2');

    expect({ outcome, reading }).toStrictEqual({
      outcome: {
        kind: 'refused',
        cause: 'other',
        reason: `atc started the session stand-in.5e1f00d2.s1 ${reason}`,
      },
      reading: {
        kind: 'failed',
        reason: 'the attempt was stopped',
        usage: { kind: 'unavailable' },
      },
    });
  },
);

test('it spawns a fresh session when the session a continue names is not one the worker named', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  const outcome = await ctx.start(
    buildMockStartRequest({
      attemptId: 'att-triage-2',
      continues: { attemptId: 'att-triage-1', session: '0b6f1d1e-3c55-4a8e-9a43-2f5d7c1e9b20' },
    }),
  );

  expect(outcome).toStrictEqual({
    kind: 'started',
    session: 'stand-in.5e1f00d2.s1#1',
    recorded: {
      repo: 'acme/notes',
      startCommit: '1111111111111111111111111111111111111111',
      sessionId: 'stand-in.5e1f00d2.s1',
      turn: '1',
      imp: 'imp-1',
      fresh: 'true',
    },
  });
});

test.each<['no_such_session' | 'session_dead']>([['no_such_session'], ['session_dead']])(
  'it spawns a fresh session under the same key when the session a continue names answers %s',
  async (code) => {
    const ctx = setupTest();

    seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

    github.tokens.seed({ token: 'github-token', user: 'mira' });
    github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

    seedAtcRepo({
      url: 'https://github.com/acme/notes.git',
      branches: { main: '1111111111111111111111111111111111111111' },
    });

    refuseAtcCall('session.submit', code);

    const outcome = await ctx.start(
      buildMockStartRequest({
        attemptId: 'att-triage-2',
        continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s9#1' },
      }),
    );

    expect(outcome).toStrictEqual({
      kind: 'started',
      session: 'stand-in.5e1f00d2.s1#1',
      recorded: {
        repo: 'acme/notes',
        startCommit: '1111111111111111111111111111111111111111',
        sessionId: 'stand-in.5e1f00d2.s1',
        turn: '1',
        imp: 'imp-1',
        fresh: 'true',
      },
    });
  },
);

test.each<[string, TurnEnd, Reading]>([
  [
    'a result',
    {
      kind: 'result',
      result: 'Accepted as a bug.',
      output: { result: { outcome: 'accepted', value: { type: 'bug' } } },
      usage: buildMockTurnUsage(),
    },
    {
      kind: 'done',
      outcome: 'accepted',
      value: { type: 'bug' },
      usage: {
        kind: 'reported',
        models: [
          {
            provider: 'anthropic',
            model: 'claude-opus-5-5',
            inputTokens: 7000,
            outputTokens: 300,
            cacheReadInputTokens: 5000,
            cacheWriteInputTokens: 800,
          },
        ],
        cost: { usd: 0.42, basis: 'list-price' },
      },
    },
  ],
  [
    'a result with no structured output',
    {
      kind: 'result',
      result: 'Done.',
      output: null,
      usage: buildMockTurnUsage({ costUsd: null, models: {} }),
    },
    {
      kind: 'failed',
      reason: 'the agent ended with no structured output',
      usage: { kind: 'reported', models: [], cost: null },
    },
  ],
  [
    'agent_error',
    { kind: 'failed', reason: 'agent_error', detail: 'the model refused', usage: null },
    { kind: 'failed', reason: 'agent_error: the model refused', usage: { kind: 'unavailable' } },
  ],
  [
    'usage_limit',
    {
      kind: 'failed',
      reason: 'usage_limit',
      detail: 'the account reached its limit',
      usage: buildMockTurnUsage({ models: {} }),
    },
    {
      kind: 'not-now',
      reason: 'usage limit: the account reached its limit',
      usage: { kind: 'reported', models: [], cost: { usd: 0.42, basis: 'list-price' } },
    },
  ],
  [
    'host_unavailable',
    {
      kind: 'failed',
      reason: 'host_unavailable',
      detail: 'the broker refused the connection',
      usage: null,
    },
    {
      kind: 'not-now',
      reason: 'host unavailable: the broker refused the connection',
      usage: { kind: 'unavailable' },
    },
  ],
  [
    'no_result',
    { kind: 'failed', reason: 'no_result', detail: 'the agent exited 0', usage: null },
    { kind: 'failed', reason: 'no_result: the agent exited 0', usage: { kind: 'unavailable' } },
  ],
  [
    'stopped',
    { kind: 'failed', reason: 'stopped', detail: 'the session was stopped', usage: null },
    { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
  ],
  [
    'process_lost',
    { kind: 'failed', reason: 'process_lost', detail: 'the agent exited 137', usage: null },
    { kind: 'gone' },
  ],
])('it reads a turn that ended with %s', async (_name, end, reading) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', end);

  const answer = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect(answer).toStrictEqual(reading);
});

test('it reads a running turn as going, with no usage', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  const answer = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect(answer).toStrictEqual({
    kind: 'going',
    lastActivityAt: expect.any(Number),
    usage: { kind: 'unavailable' },
  });
});

test('it reads an attempt at its own turn after a later attempt continues the session', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  endAtcTurn('att-triage-1', {
    kind: 'failed',
    reason: 'agent_error',
    detail: 'the model refused',
    usage: null,
  });

  await ctx.start(
    buildMockStartRequest({
      attemptId: 'att-triage-2',
      continues: { attemptId: 'att-triage-1', session: 'stand-in.5e1f00d2.s1#1' },
    }),
  );

  const answer = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect(answer).toStrictEqual({
    kind: 'failed',
    reason: 'agent_error: the model refused',
    usage: { kind: 'unavailable' },
  });
});

test('it reads an attempt whose session atc no longer lists as gone', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  removeAtcSession('stand-in.5e1f00d2.s1');

  const answer = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect(answer).toStrictEqual({ kind: 'gone' });
});

test('it stops the session and keeps it listed, so the attempt reads stopped', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  const stopped = await ctx.stop('att-triage-1', 'stand-in.5e1f00d2.s1#1');
  const reading = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect({ stopped, reading }).toStrictEqual({
    stopped: 'stopped',
    reading: { kind: 'failed', reason: 'the attempt was stopped', usage: { kind: 'unavailable' } },
  });
});

test('it forgets the session, sending back the token that confirms its imp is destroyed', async () => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['spawn', 'read', 'kill'] });

  github.tokens.seed({ token: 'github-token', user: 'mira' });
  github.repos.seed({ fullName: 'acme/notes', defaultBranch: 'main' });

  seedAtcRepo({
    url: 'https://github.com/acme/notes.git',
    branches: { main: '1111111111111111111111111111111111111111' },
  });

  await ctx.start(buildMockStartRequest());

  const forgotten = await ctx.forget('att-triage-1', 'stand-in.5e1f00d2.s1#1');
  const reading = await ctx.read('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect({ forgotten, reading }).toStrictEqual({
    forgotten: 'forgotten',
    reading: { kind: 'gone' },
  });
});

test.each<['stop' | 'forget', 'absent']>([
  ['stop', 'absent'],
  ['forget', 'absent'],
])('it answers %s for a session atc no longer lists with %s', async (call, expected) => {
  const ctx = setupTest();

  seedAtcGrant({ token: 'worker-token', scopes: ['kill'] });

  const answer = await ctx[call]('att-triage-1', 'stand-in.5e1f00d2.s1#1');

  expect(answer).toBe(expected);
});
