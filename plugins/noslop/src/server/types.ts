// What a call to impd came to. `unavailable` is impd out of reach, out of capacity or silent, which
// is no fault of the work.
export type ImpCall<Value> =
  | { readonly kind: 'done'; readonly value: Value }
  | { readonly kind: 'unavailable'; readonly reason: string }
  | { readonly kind: 'refused'; readonly reason: string };

export interface ImpSpec {
  readonly project: string;
  readonly name: string;
  readonly image: string;
  readonly memoryMib: number;
  readonly maxMemoryMib: number;
  readonly backup: boolean;

  // the imp reaches nothing but what its grants serve
  readonly egress: 'none';
}

export interface ImpGrant {
  readonly secret: string;

  // the request paths the broker serves under the grant; left out, every path
  readonly paths?: readonly string[];

  // the repos a GitHub App secret reaches, all of one owner
  readonly repos?: { readonly owner: string; readonly names: readonly string[] };
}

export interface ImpCommand {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface ImpProcess {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;

  // `code` is null when a signal ended the command; rejects when the connection to it is lost
  readonly exit: Promise<{ readonly code: number | null; readonly signal: string | null }>;

  // ends the command
  readonly close: () => void;
}

export interface ListedImp {
  // impd's own ID of the imp, which a later imp of the same name doesn't share
  readonly id: string;
  readonly project: string | null;
  readonly name: string;
}

// The calls the `noslop-imp` worker makes on impd. An `imp` is `<project>/<name>`.
export interface ImpHost {
  // the ChatGPT account ID of an OAuth secret's sign-in, or null when impd lists none
  readonly readCodexAccount: (secret: string) => Promise<ImpCall<string | null>>;

  // answers once the imp runs
  readonly createImp: (spec: ImpSpec) => Promise<ImpCall<null>>;
  readonly grantSecret: (imp: string, grant: ImpGrant) => Promise<ImpCall<null>>;

  // starts the command only when the broker is set up for it
  readonly startCommand: (imp: string, command: ImpCommand) => Promise<ImpCall<ImpProcess>>;
  readonly listImps: () => Promise<ImpCall<readonly ListedImp[]>>;

  // An imp that is already gone is removed. With an `id`, only the imp of that ID goes, and an imp
  // that has since taken its name stays.
  readonly removeImp: (imp: string, id?: string) => Promise<ImpCall<null>>;
}

// what the worker reads of a subprocess it started
interface SpawnedProcess {
  readonly stdout: { readonly text: () => Promise<string> };
  readonly stderr: { readonly text: () => Promise<string> };
  readonly exited: Promise<unknown>;

  // null when a signal ended the process
  readonly exitCode: number | null;
}

interface SpawnOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

// Starts a subprocess with its output piped. The server install passes its own, such as
// `startSpawn` of `@boxxy/spawn-subprocess`.
export type Spawn = (argv: readonly string[], options: SpawnOptions) => SpawnedProcess;
