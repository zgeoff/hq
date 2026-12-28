import type { ProcessExit } from '@boxxy/kit/server';
import type { WorkerProcessDependencies } from '@boxxy/worker-process/server';

export interface NoslopCommandPlace {
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
}

export async function runNoslopCommand(
  command: readonly string[],
  place: NoslopCommandPlace,
  spawn: WorkerProcessDependencies['spawn'],
): Promise<ProcessExit> {
  const child = spawn(command, { cwd: place.folder, env: place.env });

  const [stdout, stderr] = await Promise.all([child.stdout.text(), child.stderr.text()]);

  await child.exited;

  // a signal leaves no exit code, and each reader takes that as a failed command
  return { code: child.exitCode ?? 1, stdout, stderr };
}
