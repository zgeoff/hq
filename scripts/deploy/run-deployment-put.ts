import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@zgeoff/std';
import { $ } from 'bun';
import { match } from 'ts-pattern';
import { formatNoAnswerMessage } from './format-no-answer-message.ts';
import { waitForServerAnswer } from './wait-for-server-answer.ts';

// The CLI reads BOXXY_URL and BOXXY_TOKEN from the environment it inherits, so the token never
// reaches a command line or a file.

// The server parses a version's files as an object, which drops this one key.
const droppedPath = '__proto__';

// the repo's own CLI, which the deployment package pins
const cliPath = join(import.meta.dir, '../../deployment/node_modules/.bin/boxxy');

interface TextSink {
  readonly write: (text: string) => unknown;
}

interface DeploymentPutContext {
  readonly env: Readonly<Record<string, string | undefined>>;

  // the folder the release runs in, which holds deployment/
  readonly workDirectory: string;
  readonly clock: Clock;
  readonly stdout: TextSink;
  readonly stderr: TextSink;
}

// The CLI's own output goes to this process's stdout and stderr, whatever the context names.
export async function runDeploymentPut(context: DeploymentPutContext): Promise<number> {
  const deploymentDirectory = join(context.workDirectory, 'deployment');
  const missing = findMissingVariable(context.env);

  if (missing !== undefined) {
    context.stderr.write(`${missing} is not set: set it in the release environment\n`);

    return 2;
  }

  const version = await readDeploymentVersion(deploymentDirectory);

  if (version.files.has(droppedPath)) {
    context.stderr.write(
      `boxxy drops a file at deployment/${droppedPath} from a version: rename the file, then push again\n`,
    );

    return 1;
  }

  // A rerun of an older run's job would make its older commit live over a newer one.
  const mainTip = await readMainTip(deploymentDirectory);

  if (mainTip !== version.commit) {
    context.stdout.write(
      `main has moved on to ${mainTip}, so this run puts nothing: the run of that commit puts it\n`,
    );

    return 0;
  }

  const serverURL = context.env['BOXXY_URL'] ?? '';
  const tries = 30;

  const probe = await waitForServerAnswer(
    serverURL,
    {
      tries,
      timeoutMs: 5000,
      pauseMs: 2000,
    },
    context.clock,
  );

  const probeFailed = match(probe)
    .with({ kind: 'no-answer' }, (noAnswer) => {
      context.stderr.write(formatNoAnswerMessage(serverURL, { tries, ...noAnswer }));

      return true;
    })
    .with({ kind: 'answered' }, () => false)
    .exhaustive();

  if (probeFailed) {
    return 1;
  }

  const inputDirectory = await mkdtemp(join(tmpdir(), 'deployment-put-'));

  try {
    const inputFile = join(inputDirectory, 'input.json');

    await writeFile(
      inputFile,
      JSON.stringify({ commit: version.commit, files: Object.fromEntries(version.files) }),
    );

    const put = Bun.spawn(
      [process.execPath, cliPath, 'versions', 'put', '--input-file', inputFile],
      { cwd: deploymentDirectory, stdio: ['ignore', 'inherit', 'inherit'] },
    );

    return await put.exited;
  } finally {
    await rm(inputDirectory, { recursive: true, force: true });
  }
}

const requiredVariables = ['BOXXY_URL', 'BOXXY_TOKEN'] as const;

// GitHub passes an unset secret or variable as an empty string.
function findMissingVariable(
  env: Readonly<Record<string, string | undefined>>,
): (typeof requiredVariables)[number] | undefined {
  return requiredVariables.find((name) => env[name] === undefined || env[name] === '');
}

// The version is every file git tracks under the folder, keyed by its path in the folder, and the
// checked-out commit as its label.
async function readDeploymentVersion(
  directory: string,
): Promise<{ commit: string; files: Map<string, string> }> {
  const head = await $`git rev-parse HEAD`.cwd(directory).text();
  const listing = await $`git ls-files -z`.cwd(directory).text();

  const files = new Map<string, string>();

  for (const path of listing.split('\0').filter((entry) => entry !== '')) {
    const text = await Bun.file(join(directory, path)).text();

    files.set(path, text);
  }

  return { commit: head.trim(), files };
}

// --exit-code fails the run when origin has no main, so an empty answer never reads as a newer tip
async function readMainTip(directory: string): Promise<string> {
  const listing = await $`git ls-remote --exit-code origin refs/heads/main`.cwd(directory).text();

  return listing.split('\t')[0] ?? '';
}
