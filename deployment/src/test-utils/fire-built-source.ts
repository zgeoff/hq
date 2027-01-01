import path from 'node:path';
import { createBunBundler } from '@boxxy/bundler-bun';
import type { Plugin } from '@boxxy/kit';
import { makeRequestAnswerer } from '@boxxy/versions';
import invariant from 'tiny-invariant';
import manifest from '../../package.json';
import deployment from '../index.ts';

interface SourceEvent {
  readonly source: string;
  readonly at: string;
  readonly payload: unknown;
  readonly live: readonly string[];
}

// Builds the deployment as the boxxy server does, and fires one of its sources in the server's own
// loader. Its context has the language's globals but none of the runtime's, such as `URL`, so code
// that passes in a plain test can still throw here.
export async function fireBuiltSource(event: SourceEvent) {
  const bundler = createBunBundler({ plugins: readPluginEntries() });

  const files = await readDeploymentFiles();
  const built = await bundler.bundle(files);

  const failure = built.ok ? '' : built.failure.join('; ');

  invariant(built.ok, `the deployment does not build: ${failure}`);

  const plugins: readonly Plugin[] = deployment.plugins;

  const answer = makeRequestAnswerer({
    load: {
      bundle: built.value,
      installed: {
        workers: plugins.flatMap((plugin) => plugin.workers ?? []).map((worker) => worker.name),
        functions: plugins.flatMap((plugin) => plugin.functions ?? []).map((handle) => handle.name),
        processes: plugins.flatMap((plugin) => plugin.processes ?? []).map((handle) => handle.name),
        reporters: plugins
          .flatMap((plugin) => plugin.reporters ?? [])
          .map((reporter) => reporter.name),
        events: plugins.flatMap((plugin) => plugin.events ?? []).map((one) => one.name),
      },
    },
    drain: () => Promise.resolve(),
  });

  return answer({ kind: 'fire', request: { version: 'test', ...event } });
}

const deploymentFolder = path.join(import.meta.dir, '../..');

// Each package the deployment depends on, to the file of its declaration entry, as boxxy's CLI
// collects them. The kit and zod stay out, because the loader answers them with its own copies.
function readPluginEntries(): Map<string, string> {
  return new Map(
    Object.keys(manifest.dependencies)
      .filter((name) => name !== '@boxxy/kit' && name !== 'zod')
      .map((name) => [name, Bun.resolveSync(name, deploymentFolder)]),
  );
}

async function readDeploymentFiles(): Promise<Map<string, Uint8Array>> {
  const found = await Promise.all(
    ['src/**/*.ts', 'prompts/*.md'].map((pattern) =>
      Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: deploymentFolder })),
    ),
  );

  const files = ['deployment.ts', ...found.flat()];

  const entries = await Promise.all(
    files
      .filter((name) => !name.includes('.test.') && !name.includes('test-utils/'))
      .map(async (name) => {
        const bytes = await Bun.file(path.join(deploymentFolder, name)).bytes();

        return [name, bytes] as const;
      }),
  );

  return new Map(entries);
}
