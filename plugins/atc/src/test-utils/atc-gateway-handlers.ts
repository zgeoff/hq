import { FLEET_CONTRACT, GATEWAY_MAJOR_HEADER } from '@atcx/contract';
import type { FleetErrorMap, TurnEnd } from '@atcx/contract';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { HttpResponse, http } from 'msw';
import { buildAtcRPCOptions, isAtcMajor } from './build-atc-rpc-options.ts';

export const atcGatewayURL = 'https://atc-gateway.example.test';

interface FakeGrant {
  readonly token: string;

  // atc's fleet scopes, such as `message`
  readonly scopes: readonly string[];
}

interface RequestContext {
  readonly grant: FakeGrant;
  readonly isMajorMatching: boolean;
}

interface SentMessage {
  // the token of the grant that sent it
  readonly token: string;
  readonly session: string;
  readonly text: string;
  readonly idempotencyKey: string;
}

interface FakeTurn {
  readonly number: number;
  readonly prompt: string;

  // the key the spawn or the submit that started it held
  readonly idempotencyKey: string | null;
  end: TurnEnd | null;
}

interface FakeWorkspace {
  readonly repoURL: string;
  readonly sha: string;
  readonly ref?: string;
}

interface FakeSession {
  readonly id: string;
  readonly mode: 'pty' | 'headless';
  readonly agent: string;
  readonly target: string;
  readonly workspace: FakeWorkspace | null;

  // the imp the session runs on; null for a session with no VM host
  readonly host: string | null;
  readonly createdAt: number;
  readonly turns: FakeTurn[];
  readonly pinned: boolean;
  alive: boolean;
}

// A spawn the gateway started a session for, as the worker sent it.
interface SpawnRequest {
  readonly session: string;
  readonly name: string | undefined;
  readonly agent: string | undefined;
  readonly daemon: string | undefined;
  readonly target: string | undefined;
  readonly model: string | undefined;
  readonly effort: string | undefined;
  readonly prompt: string;
  readonly skills: readonly string[] | undefined;
  readonly tools: readonly string[] | undefined;
  readonly outputSchema: unknown;
  readonly workspace: unknown;
  readonly idempotencyKey: string;
}

interface KeyedAnswer {
  readonly payload: string;
  readonly session: string;
  readonly turn: number;
}

// atc's gateway qualifies a session ID as `<daemon>.<incarnation>.<local-id>`, and answers
// `no_such_session` for any other form
const qualifiedSessionPattern = /^[^.]+\.[^.]+\..+$/u;
const daemon = 'stand-in';
const incarnation = '5e1f00d2';

// by token
const grants = new Map<string, FakeGrant>();

// by qualified ID
const sessions = new Map<string, FakeSession>();

// by `<token> <procedure> <key>`
const keyedAnswers = new Map<string, KeyedAnswer>();

// by `<token> <key>`, the payload of each message refused as `session_dead`
const refusedMessages = new Map<string, string>();

// every message the gateway posted, in order
export const sentMessages: SentMessage[] = [];

// every spawn that started a session, in order
export const spawnRequests: SpawnRequest[] = [];
const fleet = implement(FLEET_CONTRACT).$context<RequestContext>();

const spawn = fleet.session.spawn.handler((call) => {
  takeRefusal(call, 'session.spawn', 'spawn');

  const input = call.input;
  const payload = JSON.stringify({ ...input, idempotencyKey: undefined });
  const keyed = readKeyedAnswer(call, 'session.spawn', input.idempotencyKey, payload);

  if (keyed !== null) {
    return { session: describeSession(readSession(call, keyed.session)), turn: keyed.turn };
  }

  const workspace =
    input.workspace?.kind === 'git' ? resolveWorkspace(call, input.workspace) : null;

  const id = `${input.daemon ?? daemon}.${incarnation}.s${sessions.size + 1}`;

  const session: FakeSession = {
    id,
    mode: input.mode ?? 'pty',
    agent: input.agent ?? 'claude',
    target: input.target ?? 'local',
    workspace,
    host: input.target === undefined ? null : `imp-${sessions.size + 1}`,
    createdAt: Date.now(),
    turns: [{ number: 1, prompt: input.prompt, idempotencyKey: input.idempotencyKey, end: null }],
    pinned: false,
    alive: true,
  };

  sessions.set(id, session);

  keyedAnswers.set(`${call.context.grant.token} session.spawn ${input.idempotencyKey}`, {
    payload,
    session: id,
    turn: 1,
  });

  spawnRequests.push({
    session: id,
    name: input.name,
    agent: input.agent,
    daemon: input.daemon,
    target: input.target,
    model: input.model,
    effort: input.effort,
    prompt: input.prompt,
    skills: input.skills,
    tools: input.tools,
    outputSchema: input.outputSchema,
    workspace: input.workspace,
    idempotencyKey: input.idempotencyKey,
  });

  takeLostReply(call, 'session.spawn');

  if (hideNextTurn) {
    hideNextTurn = false;

    return { session: describeSession(session) };
  }

  return { session: describeSession(session), turn: 1 };
});

const submit = fleet.session.submit.handler((call) => {
  takeRefusal(call, 'session.submit', 'spawn');

  const input = call.input;
  const payload = JSON.stringify({ session: input.session, text: input.text });

  const keyed =
    input.idempotencyKey === undefined
      ? null
      : readKeyedAnswer(call, 'session.submit', input.idempotencyKey, payload);

  if (keyed !== null) {
    return { turn: keyed.turn };
  }

  const session = readSession(call, input.session);
  const number = session.turns.length + 1;

  session.alive = true;

  session.turns.push({
    number,
    prompt: input.text,
    idempotencyKey: input.idempotencyKey ?? null,
    end: null,
  });

  if (input.idempotencyKey !== undefined) {
    keyedAnswers.set(`${call.context.grant.token} session.submit ${input.idempotencyKey}`, {
      payload,
      session: session.id,
      turn: number,
    });
  }

  takeLostReply(call, 'session.submit');

  if (hideNextTurn) {
    hideNextTurn = false;

    return {};
  }

  return { turn: number };
});

const get = fleet.session.get.handler((call) => {
  takeRefusal(call, 'session.get', 'read');

  const session = readSession(call, call.input.session);

  const turn =
    call.input.turn === undefined
      ? session.turns.at(-1)
      : session.turns.find((each) => each.number === call.input.turn);

  return {
    session: describeSession(session),
    prompt: turn?.prompt ?? null,
    lastActivityAt: session.createdAt,
    pending: null,
    result: null,
    sessionRecord: null,
    turn:
      turn === undefined
        ? null
        : { number: turn.number, state: turn.end === null ? 'running' : 'ended', end: turn.end },
  };
});

// The fleet sends every kill stop-only, so the session stays listed.
const kill = fleet.session.kill.handler((call) => {
  takeRefusal(call, 'session.kill', 'kill');

  const session = readSession(call, call.input.session);
  const stopped = session.alive;

  for (const turn of session.turns) {
    turn.end ??= {
      kind: 'failed',
      reason: 'stopped',
      detail: 'the session was stopped',
      usage: null,
    };
  }

  session.alive = false;

  return { stopped };
});

// A forget of a session on an imp answers a confirm token first, and destroys the imp when the
// token comes back.
const forget = fleet.session.forget.handler((call) => {
  takeRefusal(call, 'session.forget', 'kill');

  const session = readSession(call, call.input.session);

  // atc checks the pin first, and a request to stop the session doesn't lift it
  if (session.pinned) {
    throw call.errors.session_pinned({
      message: `session ${session.id} is pinned; unpin it before forgetting it`,
      data: { session: session.id },
    });
  }

  if (session.alive && call.input.stop !== true) {
    throw call.errors.session_live({
      message: `session ${session.id} is live; stop it before forgetting it`,
      data: { session: session.id },
    });
  }

  const confirmToken = `confirm-${session.id}`;

  if (session.host !== null && call.input.confirmToken !== confirmToken) {
    return { confirmToken, expiresAt: Date.now() + 60_000 };
  }

  sessions.delete(session.id);

  return {
    forgotten: true as const,
    destroyed: session.host !== null,
    workspace: { outcome: 'none' as const },
  };
});

const message = fleet.session.message.handler((call) => {
  takeRefusal(call, 'session.message', 'message');

  const session = sessions.get(call.input.session);

  if (!qualifiedSessionPattern.test(call.input.session) || session === undefined) {
    throw call.errors.no_such_session({ message: `no session '${call.input.session}'` });
  }

  // Like atc, the gateway holds each key once per grant, whatever session it names.
  const index = sentMessages.findIndex(
    (sent) =>
      sent.token === call.context.grant.token && sent.idempotencyKey === call.input.idempotencyKey,
  );

  const held = sentMessages[index];

  if (held === undefined) {
    const refusedKey = `${call.context.grant.token} ${call.input.idempotencyKey}`;
    const payload = JSON.stringify({ session: call.input.session, text: call.input.text });
    const refused = refusedMessages.get(refusedKey);

    if (refused !== undefined && refused !== payload) {
      throw call.errors.idempotency_conflict({
        message: `idempotency key '${call.input.idempotencyKey}' was first used with a different session.message payload`,
      });
    }

    // atc's gateway sends a key to run only once, and its daemon keeps no key it refused
    if (refused !== undefined) {
      throw call.errors.outcome_unknown({
        message: `the session.message under idempotency key '${call.input.idempotencyKey}' may or may not have taken effect`,
      });
    }

    // only a new key meets the check, so a held key is answered after its session's process is gone
    if (!session.alive) {
      refusedMessages.set(refusedKey, payload);

      throw call.errors.session_dead({
        message: `session '${call.input.session}' has no live process`,
      });
    }

    sentMessages.push({
      token: call.context.grant.token,
      session: call.input.session,
      text: call.input.text,
      idempotencyKey: call.input.idempotencyKey,
    });

    return { message: `message-${sentMessages.length}`, status: 'queued' as const };
  }

  if (held.session !== call.input.session || held.text !== call.input.text) {
    throw call.errors.idempotency_conflict({
      message: `idempotency key '${call.input.idempotencyKey}' was first used with a different session.message payload`,
    });
  }

  return { message: `message-${index + 1}`, status: 'queued' as const };
});

const rpc = new RPCHandler(
  { session: { spawn, submit, get, kill, forget, message } },
  buildAtcRPCOptions<RequestContext>(),
);

// A small atc gateway that serves the headless session calls and `session.message` through atc's
// own fleet contract. Like atc, it holds each keyed call once per grant and key. A headless turn
// runs until the test ends it with `endAtcTurn`.
export const atcGatewayHandlers = [
  http.post(`${atcGatewayURL}/rpc/*`, async (info) => {
    const request = info.request;
    const token = request.headers.get('authorization')?.replace(/^Bearer /u, '');
    const grant = token === undefined ? undefined : grants.get(token);

    if (grant === undefined) {
      return new HttpResponse(null, { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    }

    const handled = await rpc.handle(request, {
      prefix: '/rpc',
      context: {
        grant,
        isMajorMatching: isAtcMajor(request.headers.get(GATEWAY_MAJOR_HEADER)),
      },
    });

    return handled.matched ? handled.response : HttpResponse.json(null, { status: 404 });
  }),
];

export function seedAtcGrant(grant: FakeGrant): void {
  grants.set(grant.token, grant);
}

// Seeds a live session by the qualified ID that atc's `session.list` returns.
export function seedAtcSession(id: string, options: { readonly pinned?: boolean } = {}): void {
  sessions.set(id, {
    id,
    mode: 'pty',
    agent: 'claude',
    target: 'local',
    workspace: null,
    host: null,
    createdAt: Date.now(),
    turns: [],
    pinned: options.pinned === true,
    alive: true,
  });
}

// Seeds a repo that a git workspace can name, with each branch's tip.
export function seedAtcRepo(repo: FakeRepo): void {
  repos.set(repo.url, repo);
}

// Makes the next call to the procedure answer the atc code, before it reads anything.
export function refuseAtcCall(procedure: Procedure, code: FleetErrorCode): void {
  refusals.set(procedure, [...(refusals.get(procedure) ?? []), code]);
}

// Makes the next call to the procedure take effect, then answer the atc code in place of its reply,
// as when the reply is lost on the way back.
export function loseAtcReply(procedure: Procedure, code: FleetErrorCode): void {
  lostReplies.set(procedure, [...(lostReplies.get(procedure) ?? []), code]);
}

// Makes atc describe the session with no workspace, from the spawn that starts it on.
export function hideAtcWorkspace(id: string): void {
  hiddenWorkspaces.add(id);
}

// Makes the next spawn or submit take effect and answer with no turn.
export function hideAtcTurn(): void {
  hideNextTurn = true;
}

// Ends the turn that the spawn or the submit under the key started.
export function endAtcTurn(idempotencyKey: string, end: TurnEnd): void {
  const turn = [...sessions.values()]
    .flatMap((session) => session.turns)
    .find((each) => each.idempotencyKey === idempotencyKey);

  if (turn === undefined) {
    throw new Error(`no turn started under the key ${idempotencyKey}`);
  }

  turn.end = end;
}

// Removes the session from the list, as a forget outside the worker does.
export function removeAtcSession(id: string): void {
  sessions.delete(id);
}

export function resetAtcGateway(): void {
  grants.clear();
  sessions.clear();
  repos.clear();
  keyedAnswers.clear();
  refusedMessages.clear();
  refusals.clear();
  lostReplies.clear();
  hiddenWorkspaces.clear();

  hideNextTurn = false;
  sentMessages.length = 0;
  spawnRequests.length = 0;
}

type FleetErrorCode = keyof FleetErrorMap;

type Procedure =
  | 'session.spawn'
  | 'session.submit'
  | 'session.get'
  | 'session.kill'
  | 'session.forget'
  | 'session.message';

// the codes the next call to each procedure answers, in order
const refusals = new Map<Procedure, FleetErrorCode[]>();

// the codes the next call to each procedure answers once it takes effect, in order
const lostReplies = new Map<Procedure, FleetErrorCode[]>();

// the sessions atc describes with no workspace
const hiddenWorkspaces = new Set<string>();

let hideNextTurn = false;

interface ErrorOptions {
  readonly message: string;
}

interface Call {
  readonly context: { readonly grant: FakeGrant };
  readonly errors: Readonly<Record<FleetErrorCode, (options: ErrorOptions) => Error>>;
}

function takeRefusal(call: Call, procedure: Procedure, scope: string): void {
  if (!call.context.grant.scopes.includes(scope)) {
    throw call.errors.insufficient_scope({ message: `the grant lacks the ${scope} scope` });
  }

  const code = refusals.get(procedure)?.shift();

  if (code !== undefined) {
    throw call.errors[code]({ message: `${code} happened` });
  }
}

function readKeyedAnswer(
  call: Call,
  procedure: Procedure,
  key: string,
  payload: string,
): KeyedAnswer | null {
  const held = keyedAnswers.get(`${call.context.grant.token} ${procedure} ${key}`);

  if (held !== undefined && held.payload !== payload) {
    throw call.errors.idempotency_conflict({
      message: `idempotency key '${key}' was first used with a different ${procedure} payload`,
    });
  }

  return held ?? null;
}

function describeSession(session: FakeSession) {
  return {
    id: session.id,
    name: session.id,
    cwd: '/work',
    state: pickSessionState(session),
    lastMsg: '',
    agent: session.agent,
    pinned: session.pinned,
    lastAttachedAt: 0,
    repoRoot: '',
    namedBy: 'auto',
    createdAt: session.createdAt,
    mode: session.mode,
    alive: session.alive,
    canEject: false,
    locator: { daemon, incarnation, targetID: session.target },
    ...(session.workspace === null || hiddenWorkspaces.has(session.id)
      ? {}
      : { workspace: { ...session.workspace, materializedAt: session.createdAt } }),
    lifecycle: {
      desired: 'run',
      vm: session.host === null ? 'none' : 'awake',
      harness: session.alive ? 'running' : 'exited',
      attachment: 'detached',
    },
    ...(session.host === null ? {} : { host: { name: session.host } }),
  } as const;
}

function pickSessionState(session: FakeSession): 'working' | 'idle' | 'exited' {
  if (!session.alive) {
    return 'exited';
  }

  return session.turns.some((turn) => turn.end === null) ? 'working' : 'idle';
}

function readSession(call: Call, id: string): FakeSession {
  const session = sessions.get(id);

  if (session === undefined) {
    throw call.errors.no_such_session({ message: `no session '${id}'` });
  }

  return session;
}

interface FakeRepo {
  // the URL a git workspace names, such as `https://github.com/acme/widgets.git`
  readonly url: string;

  // each branch's tip, by name
  readonly branches: Readonly<Record<string, string>>;
}

// by URL
const repos = new Map<string, FakeRepo>();

interface GitWorkspace {
  readonly url: string;
  readonly ref?: string | undefined;
  readonly sha?: string | undefined;
}

function resolveWorkspace(call: Call, workspace: GitWorkspace): FakeWorkspace {
  const repo = repos.get(workspace.url);

  if (repo === undefined) {
    throw call.errors.clone_failed({ message: `no repo at ${workspace.url}` });
  }

  if (workspace.sha !== undefined) {
    return { repoURL: workspace.url, sha: workspace.sha };
  }

  const sha = workspace.ref === undefined ? undefined : repo.branches[workspace.ref];

  if (workspace.ref === undefined || sha === undefined) {
    throw call.errors.ref_not_found({
      message: `origin has no branch or tag '${workspace.ref ?? ''}'`,
    });
  }

  return { repoURL: workspace.url, sha, ref: workspace.ref };
}

function takeLostReply(call: Call, procedure: Procedure): void {
  const code = lostReplies.get(procedure)?.shift();

  if (code !== undefined) {
    throw call.errors[code]({ message: `${code} happened` });
  }
}
