import { ignoreRejection } from '@zgeoff/std';
import type {
  ImpCall,
  ImpCommand,
  ImpGrant,
  ImpHost,
  ImpSpec,
  ListedImp,
} from '../server/types.ts';

// the end a test gives a command: what it printed, and how it exited
interface FakeImpExit {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly code?: number | null;
  readonly signal?: string | null;
}

// One command the fake started. It runs until the test ends it or the worker closes it.
interface FakeImpCommand {
  readonly imp: string;
  readonly command: ImpCommand;
  readonly isClosed: () => boolean;
  readonly writeStdout: (text: string) => void;
  readonly end: (exit: FakeImpExit) => void;

  // loses the connection to the command
  readonly drop: (reason: string) => void;
}

type FakeMethod = keyof ImpHost;

// An impd in memory. It keeps the imps it holds as `<project>/<name>`, and records each call.
export function createFakeImpHost() {
  const imps = new Set<string>();
  const ids = new Map<string, string>();

  const created: ImpSpec[] = [];
  const grants: { readonly imp: string; readonly grant: ImpGrant }[] = [];
  const commands: FakeImpCommand[] = [];
  const removed: string[] = [];
  const removalsAsked: string[] = [];
  const secretsRead: string[] = [];

  const failures = new Map<FakeMethod, ImpCall<never>>();
  const holds = new Map<FakeMethod, Promise<void>>();

  let account: string | null = 'account-kettle';
  let nextID = 0;

  // each imp gets an ID of its own, a second one of a name included
  const addImp = (imp: string): void => {
    nextID += 1;

    imps.add(imp);
    ids.set(imp, `imp-${nextID}`);
  };

  const answerCall = async <Value>(
    method: FakeMethod,
    act: () => Value,
  ): Promise<ImpCall<Value>> => {
    await holds.get(method);

    return failures.get(method) ?? { kind: 'done', value: act() };
  };

  const host: ImpHost = {
    readCodexAccount: (secret) =>
      answerCall('readCodexAccount', () => {
        secretsRead.push(secret);

        return account;
      }),
    createImp: (spec) => {
      // impd refuses a second imp of a name, as its `CONFLICT` does
      if (!failures.has('createImp') && imps.has(`${spec.project}/${spec.name}`)) {
        return Promise.resolve({
          kind: 'refused',
          reason: `an imp named ${spec.name} already exists`,
        });
      }

      return answerCall('createImp', () => {
        created.push(spec);

        addImp(`${spec.project}/${spec.name}`);

        return null;
      });
    },
    grantSecret: (imp, grant) =>
      answerCall('grantSecret', () => {
        grants.push({ imp, grant });

        return null;
      }),
    startCommand: (imp, command) =>
      answerCall('startCommand', () => {
        const started = startFakeCommand(imp, command);

        commands.push(started.control);

        return started.process;
      }),
    listImps: () =>
      answerCall('listImps', (): readonly ListedImp[] =>
        [...imps].map((imp) => {
          const [project = '', name = ''] = imp.split('/');

          return { id: ids.get(imp) ?? '', project, name };
        }),
      ),
    removeImp: (imp, id) => {
      removalsAsked.push(imp);

      return answerCall('removeImp', () => {
        if ((id === undefined || ids.get(imp) === id) && imps.delete(imp)) {
          removed.push(imp);
        }

        return null;
      });
    },
  };

  return {
    host,
    imps,
    created,
    grants,
    commands,

    // the imps it held and then removed
    removed,

    // each removal as it is asked for, before a hold or a failure answers it
    removalsAsked,
    secretsRead,

    addImp,
    setAccount: (next: string | null): void => {
      account = next;
    },

    // every later call of the method answers this
    failCalls: (method: FakeMethod, kind: 'unavailable' | 'refused', reason: string): void => {
      failures.set(method, { kind, reason });
    },

    // every later call of the method is answered again
    restoreCalls: (method: FakeMethod): void => {
      failures.delete(method);
    },

    // keeps every later call of the method waiting until the returned function runs
    holdCalls: (method: FakeMethod): (() => void) => {
      const gate = Promise.withResolvers<void>();

      holds.set(method, gate.promise);

      return () => {
        holds.delete(method);
        gate.resolve();
      };
    },
  };
}

function startFakeCommand(imp: string, command: ImpCommand) {
  const stdout = new TransformStream<Uint8Array, Uint8Array>();
  const stderr = new TransformStream<Uint8Array, Uint8Array>();

  const exit = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const writers = { stdout: stdout.writable.getWriter(), stderr: stderr.writable.getWriter() };

  const encoder = new TextEncoder();

  let isClosed = false;
  let isEnded = false;

  const write = (writer: WritableStreamDefaultWriter<Uint8Array>, text: string): void => {
    ignoreRejection(writer.write(encoder.encode(text)), 'a closed command takes no output');
  };

  const endStreams = (): void => {
    if (!isEnded) {
      isEnded = true;

      ignoreRejection(writers.stdout.close(), 'the reader may have cancelled the stream');
      ignoreRejection(writers.stderr.close(), 'the reader may have cancelled the stream');
    }
  };

  const drop = (reason: string): void => {
    exit.reject(new Error(reason));

    endStreams();
  };

  // a command closed with no one waiting on it leaves no unhandled rejection
  ignoreRejection(exit.promise, 'the test reads the exit where it matters');

  const control: FakeImpCommand = {
    imp,
    command,
    isClosed: () => isClosed,
    writeStdout: (text) => {
      write(writers.stdout, text);
    },
    end: (ended) => {
      if (ended.stdout !== undefined) {
        write(writers.stdout, ended.stdout);
      }

      if (ended.stderr !== undefined) {
        write(writers.stderr, ended.stderr);
      }

      endStreams();

      exit.resolve({
        code: ended.code === undefined ? 0 : ended.code,
        signal: ended.signal ?? null,
      });
    },
    drop,
  };

  return {
    control,
    process: {
      // a reader takes each chunk as the test writes it
      stdout: stdout.readable,
      stderr: stderr.readable,
      exit: exit.promise,
      close: () => {
        if (!isClosed) {
          isClosed = true;

          drop('the command was closed');
        }
      },
    },
  };
}
