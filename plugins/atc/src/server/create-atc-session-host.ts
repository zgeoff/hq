import type { StartOutcome, StartRequest, WorkerPort } from '@boxxy/model';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { atcSession } from '../atc-session.ts';
import { pluginSettingsSchema } from '../plugin-settings-schema.ts';
import { parseGatewayError } from './parse-gateway-error.ts';
import { pickRepoRefusal } from './pick-repo-refusal.ts';
import { pickStartRefusal } from './pick-start-refusal.ts';
import { pickTurnReading } from './pick-turn-reading.ts';
import { readDefaultBranch } from './read-default-branch.ts';
import { renderAtcPrompt } from './render-atc-prompt.ts';
import type { Fleet } from './types.ts';

export interface AtcSessionConfig {
  // the deployment's allowlist of `owner/name` repos the worker may start a session in, the same
  // list the merge job may write to
  readonly repos: readonly string[];

  // the folder on the atc daemon's host that holds the skills source checked out at each pin, as
  // `<skillsRoot>/<ref>`
  readonly skillsRoot: string;

  // a token that reads the metadata of every repo a flow names, and writes nothing
  readonly githubToken: string;

  // the request function the worker calls GitHub with, such as the global `fetch`
  readonly fetch: typeof fetch;
}

// what the worker keeps of a session it spawned or submitted to
interface StartedTurn {
  readonly session: string;
  readonly turn: number;
  readonly startCommit: string;
  readonly imp: string | null;
}

// what a spawn reads of the run beside the request
interface SpawnScope {
  readonly settings: z.output<typeof atcSession.settings>;
  readonly skills: z.output<typeof pluginSettingsSchema>;
  readonly repo: string;
}

// boxxy's dispatch builds `outcomes` as a draft-07 object schema, which atc's `outputSchema` takes
const outputSchemaSchema = z.record(z.string(), z.json());

// The `atc-session` worker's port. Each attempt is one turn of a headless atc session. The worker
// keeps nothing in memory but the repos' default branches: it names each attempt's session and
// turn in the session it answers, so a read after a restart finds the attempt's turn.
export function createAtcSessionHost(fleet: Fleet, config: AtcSessionConfig): WorkerPort {
  const defaultBranches = new Map<string, string>();

  const readBranch = async (repo: string): Promise<string | null> => {
    const known = defaultBranches.get(repo);

    if (known !== undefined) {
      return known;
    }

    const branch = await readDefaultBranch(repo, config.githubToken, config.fetch);

    if (branch !== null) {
      defaultBranches.set(repo, branch);
    }

    return branch;
  };

  const spawnTurn = async (
    request: StartRequest,
    prompt: string,
    scope: SpawnScope,
  ): Promise<StartedTurn | StartOutcome> => {
    const url = `https://github.com/${scope.repo}.git`;
    const startCommit = request.rerun?.['startCommit'];
    let ref: string | null = null;

    if (startCommit === undefined) {
      try {
        ref = await readBranch(scope.repo);
      } catch (error) {
        return { kind: 'refused', cause: 'not-now', reason: String(error) };
      }

      if (ref === null) {
        return {
          kind: 'refused',
          cause: 'other',
          reason: `the worker's GitHub token can't read ${scope.repo}`,
        };
      }
    }

    const outputSchema = outputSchemaSchema.parse(request.outcomes);

    const workspace =
      ref === null
        ? { kind: 'git' as const, url, sha: startCommit }
        : { kind: 'git' as const, url, ref };

    const skills = scope.settings.skills.map(
      (name) => `${config.skillsRoot}/${scope.skills?.skills.ref ?? ''}/skills/${name}`,
    );

    const spawned = await sendFleetCall(() =>
      fleet.session.spawn({
        mode: 'headless',
        name: `${request.step} ${request.context.item}`,
        idempotencyKey: request.attemptId,
        agent: scope.settings.agent,
        ...(scope.settings.daemon !== undefined && { daemon: scope.settings.daemon }),
        target: scope.settings.target,
        model: scope.settings.model,
        effort: scope.settings.effort,
        prompt,
        skills,
        tools: [...scope.settings.tools],
        outputSchema,
        workspace,
      }),
    );

    if (!spawned.ok) {
      return pickStartRefusal(spawned.error);
    }

    const answer = spawned.value;

    if (answer.turn === undefined) {
      return stopUnheld(answer.session.id, 'with no turn');
    }

    if (answer.session.workspace === undefined) {
      return stopUnheld(answer.session.id, 'with no checked-out commit');
    }

    return {
      session: answer.session.id,
      turn: answer.turn,
      startCommit: answer.session.workspace.sha,
      imp: answer.session.host?.name ?? null,
    };
  };

  // A session with no turn gives the attempt nothing to read, and one with no commit gives a rerun
  // nothing to reproduce, so the worker stops it and fails the attempt.
  const stopUnheld = (session: string, lack: string): Promise<StartOutcome> =>
    stopStarted(session, {
      kind: 'refused',
      cause: 'other',
      reason: `atc started the session ${session} ${lack}`,
    });

  // Stops a session the start can't hand to dispatch, then answers the refusal. A session atc no
  // longer knows is already stopped. Any other failed stop answers `unknown`, so dispatch's resend
  // stops it again.
  const stopStarted = async (session: string, refusal: StartOutcome): Promise<StartOutcome> => {
    const killed = await sendFleetCall(() => fleet.session.kill({ session }));

    if (!killed.ok && !hasGatewayCode(killed.error, ['no_such_session'])) {
      return { kind: 'unknown', reason: `the worker could not stop ${session}` };
    }

    return refusal;
  };

  // Submits the run's prompt as the next turn of the session the run continues. Answers null when
  // that session is gone, so the start spawns a fresh one.
  const submitTurn = async (
    request: StartRequest,
    prompt: string,
    session: string,
  ): Promise<StartedTurn | StartOutcome | null> => {
    const submitted = await sendFleetCall(() =>
      fleet.session.submit({ session, text: prompt, idempotencyKey: request.attemptId }),
    );

    if (!submitted.ok) {
      return hasGatewayCode(submitted.error, ['no_such_session', 'session_dead'])
        ? null
        : pickStartRefusal(submitted.error);
    }

    const turn = submitted.value.turn;

    if (turn === undefined) {
      return stopUnheld(session, 'but answered the submit with no turn');
    }

    const got = await sendFleetCall(() => fleet.session.get({ session, turn }));

    // The turn has started. A read that may pass on a resend answers `unknown`, and dispatch's
    // resend under the same key reads the turn again; any other refusal stops the turn first.
    if (!got.ok) {
      const refusal = pickStartRefusal(got.error);

      return refusal.kind === 'unknown' ? refusal : stopStarted(session, refusal);
    }

    if (got.value.session.workspace === undefined) {
      return stopUnheld(session, 'with no checked-out commit');
    }

    return {
      session,
      turn,
      startCommit: got.value.session.workspace.sha,
      imp: got.value.session.host?.name ?? null,
    };
  };

  return {
    start: async (request) => {
      const settings = atcSession.settings.parse(request.settings);
      const skills = pluginSettingsSchema.parse(request.pluginSettings);
      const repo = request.context.fields['repo'] ?? null;
      const refusal = pickSettingsRefusal(repo, settings.skills, skills !== null);

      if (refusal !== null || repo === null) {
        return { kind: 'refused', cause: 'other', reason: refusal ?? 'the run names no repo' };
      }

      const repoRefusal = pickRepoRefusal(repo, config.repos);

      if (repoRefusal !== null) {
        return { kind: 'refused', cause: 'other', reason: repoRefusal };
      }

      const template = request.files[settings.prompt];

      invariant(template !== undefined, "the version holds each file a recipe's settings name");

      const prompt = renderAtcPrompt(template, request);
      const continued = readHostedSession(request.continues?.session ?? null);

      const submitted =
        continued === null ? null : await submitTurn(request, prompt, continued.session);

      const spawned =
        submitted === null ? await spawnTurn(request, prompt, { settings, skills, repo }) : null;

      const started = submitted ?? spawned;

      invariant(started !== null, 'a start that submits nothing spawns');

      if (!('turn' in started)) {
        return started;
      }

      const fresh = request.continues !== null && submitted === null;

      return {
        kind: 'started',
        session: `${started.session}#${started.turn}`,
        recorded: {
          repo,
          startCommit: started.startCommit,
          sessionId: started.session,
          turn: String(started.turn),
          ...(started.imp === null ? {} : { imp: started.imp }),
          ...(fresh ? { fresh: 'true' } : {}),
        },
      };
    },

    read: async (attempt) => {
      if (attempt.session === null) {
        return { kind: 'gone' };
      }

      const hosted = parseHostedSession(attempt.session);

      try {
        const answer = await fleet.session.get(hosted);

        return pickTurnReading(answer);
      } catch (error) {
        if (hasGatewayCode(error, ['no_such_session'])) {
          return { kind: 'gone' };
        }

        throw error;
      }
    },

    stop: async (attempt) => {
      if (attempt.session === null) {
        return 'absent';
      }

      try {
        await fleet.session.kill({ session: parseHostedSession(attempt.session).session });

        return 'stopped';
      } catch (error) {
        if (hasGatewayCode(error, ['no_such_session'])) {
          return 'absent';
        }

        throw error;
      }
    },

    forget: async (attempt) => {
      if (attempt.session === null) {
        return 'absent';
      }

      const session = parseHostedSession(attempt.session).session;

      try {
        const answer = await fleet.session.forget({ session, stop: true });

        if ('confirmToken' in answer) {
          await fleet.session.forget({ session, stop: true, confirmToken: answer.confirmToken });
        }

        return 'forgotten';
      } catch (error) {
        if (hasGatewayCode(error, ['no_such_session'])) {
          return 'absent';
        }

        throw error;
      }
    },
  };
}

type FleetResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

// Only a fleet call's own failure is atc's answer; a bug in the worker still throws.
async function sendFleetCall<T>(call: () => Promise<T>): Promise<FleetResult<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return { ok: false, error };
  }
}

function hasGatewayCode(error: unknown, codes: readonly string[]): boolean {
  const code = parseGatewayError(error)?.code;

  return code !== undefined && codes.includes(code);
}

// a repo and a skill name each become part of a URL or a path on the daemon's host
const repoPattern = /^(?!\.\.?\/)[\w.-]+\/(?!\.\.?$)[\w.-]+$/u;
const skillNamePattern = /^(?!\.\.?$)[\w.-]+$/u;

function pickSettingsRefusal(
  repo: string | null,
  skills: readonly string[],
  hasSkillsSource: boolean,
): string | null {
  if (repo === null) {
    return 'the run names no repo';
  }

  if (!repoPattern.test(repo)) {
    return `the repo ${repo} is not an owner/name pair`;
  }

  const badSkill = skills.find((skill) => !skillNamePattern.test(skill));

  if (badSkill !== undefined) {
    return `the skill ${badSkill} is not a folder name`;
  }

  if (skills.length > 0 && !hasSkillsSource) {
    return "the recipe names skills, and the deployment's settings name no skills source";
  }

  return null;
}

const hostedSessionPattern = /^[^#]+#[1-9]\d*$/u;

// A continue of a session another worker named, such as an SDK session from before a recipe moved
// to this worker, has no atc session to submit to, so the start spawns a fresh one.
function readHostedSession(
  hosted: string | null,
): { readonly session: string; readonly turn: number } | null {
  return hosted !== null && hostedSessionPattern.test(hosted) ? parseHostedSession(hosted) : null;
}

// The worker names an attempt's session `<atc session>#<turn>`. atc's session IDs hold no `#`.
function parseHostedSession(hosted: string): { readonly session: string; readonly turn: number } {
  const at = hosted.lastIndexOf('#');
  const turn = Number(hosted.slice(at + 1));

  invariant(at > 0 && Number.isInteger(turn) && turn > 0, `the worker named ${hosted}`);

  return { session: hosted.slice(0, at), turn };
}
