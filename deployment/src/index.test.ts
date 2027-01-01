import { expect, test } from 'bun:test';
import { checkDeployment } from '@boxxy/kit';
import type { Plugin } from '@boxxy/kit';
import deployment from './index.ts';

test('it passes the check with what its own plug-ins declare as installed', () => {
  const plugins: readonly Plugin[] = deployment.plugins;

  const checked = checkDeployment({
    deployment,
    live: null,
    workers: plugins.flatMap((plugin) => plugin.workers ?? []).map((worker) => worker.name),
    functions: plugins.flatMap((plugin) => plugin.functions ?? []).map((handle) => handle.name),
    processes: plugins.flatMap((plugin) => plugin.processes ?? []).map((handle) => handle.name),
    reporters: plugins.flatMap((plugin) => plugin.reporters ?? []).map((reporter) => reporter.name),
    events: plugins.flatMap((plugin) => plugin.events ?? []).map((event) => event.name),
  });

  expect(checked).toMatchObject({ ok: true });
});

test("it declares the steps of the owner's engine beside the steps its plug-ins serve", () => {
  const plugins: readonly Plugin[] = deployment.plugins;
  const steps = [...plugins.flatMap((plugin) => plugin.steps ?? []), ...(deployment.steps ?? [])];

  expect(steps.map((step) => step.name)).toStrictEqual([
    'merge',
    'review',
    'changed-paths',
    'triage',
    'design',
    'build',
  ]);
});

test('it declares the red-main, alert-firing and alert-review sources', () => {
  expect(deployment.sources?.map((source) => source.name)).toStrictEqual([
    'red-main',
    'alert-firing',
    'alert-review',
  ]);
});
