import {
  ExecError,
  ORPCError,
  OperationError,
  createImpClient,
  readErrorStatus,
  waitForOperation,
} from '@impz/client';
import type { Changed, ImpClient } from '@impz/client';
import { ignoreRejection, isRecord } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import type { ImpCall, ImpHost, ImpProcess } from './types.ts';

export interface ImpzImpHostConfig {
  readonly url: string;
  readonly token: string;
}

export interface ImpzImpHostDependencies {
  readonly clock: Pick<Clock, 'schedule'>;
  readonly fetch: typeof fetch;
}

// how long a call waits for impd before it counts as no answer
const callLimitMs = 30_000;

// a create also boots the imp
const createLimitMs = 120_000;

export function createImpzImpHost(
  config: ImpzImpHostConfig,
  dependencies: ImpzImpHostDependencies,
): ImpHost {
  const client = createImpClient({
    url: config.url,
    token: config.token,
    fetch: (request) => dependencies.fetch(request),
  });

  const runCall = async <Value>(
    call: (signal: AbortSignal) => Promise<Value>,
    limitMs = callLimitMs,
  ): Promise<ImpCall<Value>> => {
    const deadline = new AbortController();

    const expired = Promise.withResolvers<never>();

    const cancel = dependencies.clock.schedule(() => {
      deadline.abort();
      expired.reject(new ImpSilenceError(limitMs));
    }, limitMs);

    try {
      return { kind: 'done', value: await Promise.race([call(deadline.signal), expired.promise]) };
    } catch (error) {
      return readImpFailure(error);
    } finally {
      cancel();
    }
  };

  return {
    readCodexAccount: (secret) =>
      runCall(async (signal) => {
        const secrets = await client.secrets.list(undefined, { signal });

        const claims = secrets.find((listed) => listed.name === secret)?.oauth?.idClaims;
        const auth = claims?.['https://api.openai.com/auth'];
        const account = isRecord(auth) ? auth['chatgpt_account_id'] : undefined;

        return typeof account === 'string' && account !== '' ? account : null;
      }),

    createImp: (spec) =>
      runCall(async (signal) => {
        const created = await client.imps.create(
          {
            name: spec.name,
            project: spec.project,
            image: spec.image,
            memoryMib: spec.memoryMib,
            maxMemoryMib: spec.maxMemoryMib,
            backup: spec.backup,
            policy: { mode: spec.egress, allow: [] },
          },
          { signal },
        );

        await waitForChange(client, created, signal);

        return null;
      }, createLimitMs),

    grantSecret: (imp, grant) =>
      runCall(async (signal) => {
        await client.grants.add(
          {
            name: imp,
            secret: grant.secret,
            ...(grant.paths !== undefined && { filter: { paths: [...grant.paths] } }),
            ...(grant.repos !== undefined && {
              scope: {
                kind: 'github-app' as const,
                owner: grant.repos.owner,
                repositories: [...grant.repos.names],
              },
            }),
          },
          { signal },
        );

        return null;
      }),

    startCommand: (imp, command) =>
      runCall(async (signal): Promise<ImpProcess> => {
        const handle = await client.openExec(imp, command.argv, {
          env: command.env,
          require: ['broker'],
        });

        // closing a command rejects its exit, which no one may be waiting on yet
        ignoreRejection(handle.exit, "the reader of the command's output takes its exit");

        // a start that answers after the deadline leaves no command behind
        if (signal.aborted) {
          handle.close();
        }

        signal.addEventListener('abort', handle.close, { once: true });

        try {
          await handle.started;
        } catch (error) {
          handle.close();
          throw error;
        }

        return {
          stdout: handle.stdout,
          stderr: handle.stderr,
          exit: handle.exit,
          close: handle.close,
        };
      }),

    listImps: () =>
      runCall(async (signal) => {
        const imps = await client.imps.list(undefined, { signal });

        return imps.map((imp) => ({ id: imp.id, project: imp.project ?? null, name: imp.name }));
      }),

    removeImp: (imp, id) =>
      runCall(async (signal) => {
        try {
          const removed = await client.imps.remove(
            { name: imp, ...(id !== undefined && { id }) },
            { signal },
          );

          await waitForChange(client, removed, signal);
        } catch (error) {
          if (!isMissingImp(error) && !isReplacedImp(error)) {
            throw error;
          }
        }

        return null;
      }),
  };
}

class ImpSilenceError extends Error {
  constructor(limitMs: number) {
    super(`impd did not answer within ${limitMs} ms`);

    this.name = 'ImpSilenceError';
  }
}

// impd out of room or not ready for the work, and an exec that lost impd. A failed operation carries
// its code alone, with no HTTP status.
const unavailableCodes: ReadonlySet<string> = new Set([
  'RAM_BUDGET_EXCEEDED',
  'DISK_FULL',
  'SERVICE_UNAVAILABLE',
  'POLICY_NOT_IN_FORCE',
  'HOST_NEEDS_REBOOT',
  'HOOK_SILENT',
  'UNREACHABLE',
  'RESTARTING',
  'CONNECTION_CLOSED',
]);

// impd's own refusals carry a code. An error with none never reached impd, or got no answer from
// it.
function readImpFailure(error: unknown): ImpCall<never> {
  const reason = error instanceof Error ? error.message : String(error);
  const code = readErrorCode(error);
  const status = readErrorStatus(error);

  const isAnswered =
    error instanceof ExecError || error instanceof OperationError || error instanceof ORPCError;

  const isUnavailable =
    !isAnswered ||
    (code !== undefined && unavailableCodes.has(code)) ||
    (status !== undefined && status >= 502 && status <= 504);

  return { kind: isUnavailable ? 'unavailable' : 'refused', reason };
}

function readErrorCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error['code'] === 'string' ? error['code'] : undefined;
}

// impd answers a change once it has stored the work, and goes on with it. A change with no operation
// had nothing left to do.
async function waitForChange(
  client: ImpClient,
  changed: Changed<unknown>,
  signal: AbortSignal,
): Promise<void> {
  if (changed.operationID !== null) {
    await waitForOperation(client, changed.operationID, { signal });
  }
}

// Whether impd found no imp to remove, in its answer or in the work that followed. Any other thing
// that is missing, such as the operation, leaves open whether the imp is gone.
function isMissingImp(error: unknown): boolean {
  if (error instanceof OperationError) {
    return error.code === 'NOT_FOUND';
  }

  return (
    error instanceof ORPCError &&
    error.code === 'NOT_FOUND' &&
    isRecord(error.data) &&
    error.data['kind'] === 'imp'
  );
}

// impd's refusal to remove an imp by an ID that its name no longer has
function isReplacedImp(error: unknown): boolean {
  return (
    error instanceof ORPCError && isRecord(error.data) && error.data['reason'] === 'id_changed'
  );
}
