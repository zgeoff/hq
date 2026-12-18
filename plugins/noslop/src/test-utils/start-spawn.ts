import type { NoslopDependencies } from '../server/build-noslop-review-body.ts';

type Spawned = ReturnType<NoslopDependencies['spawn']>;

// The `spawn` a server install passes, on Bun's.
export function startSpawn(
  argv: readonly string[],
  options: Parameters<NoslopDependencies['spawn']>[1],
): Spawned {
  return Bun.spawn([...argv], {
    cwd: options.cwd,
    env: { ...options.env },
    detached: options.detached ?? false,
    stdout: 'pipe',
    stderr: 'pipe',
  });
}
