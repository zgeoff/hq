import { systemClock } from '@zgeoff/std';
import { runDeploymentPut } from './run-deployment-put.ts';

process.exitCode = await runDeploymentPut({
  env: process.env,
  workDirectory: process.cwd(),
  clock: systemClock,
  stdout: process.stdout,
  stderr: process.stderr,
});
