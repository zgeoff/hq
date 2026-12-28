import { readFileSync } from 'node:fs';
import type { NoslopDependencies } from '../server/build-noslop-review-body.ts';

export interface FakeSpawnExit {
  readonly code?: number;
  readonly stdout?: string;
  readonly stderr?: string;
}

interface FakeSpawnCall {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;

  // what the file `noslop post` names held when the command started
  readonly file: string | null;
}

// A `spawn` that runs nothing. Each noslop command exits as the test set it, and exits 0 with no
// output until then.
export function createFakeSpawn() {
  const calls: FakeSpawnCall[] = [];

  const exits = new Map<string, FakeSpawnExit>();

  const spawn: NoslopDependencies['spawn'] = (argv, options) => {
    const command = argv[1] ?? '';
    const exit = exits.get(command) ?? {};
    const file = command === 'post' ? readFileSync(argv[2] ?? '', 'utf8') : null;

    calls.push({ argv, env: options.env, file });

    return {
      pid: 0,
      stdout: { text: () => Promise.resolve(exit.stdout ?? '') },
      stderr: { text: () => Promise.resolve(exit.stderr ?? '') },
      exited: Promise.resolve(exit.code ?? 0),
      exitCode: exit.code ?? 0,
      signalCode: null,
    };
  };

  return {
    spawn,
    calls,
    setExit: (command: 'post' | 'check', exit: FakeSpawnExit): void => {
      exits.set(command, exit);
    },
  };
}
