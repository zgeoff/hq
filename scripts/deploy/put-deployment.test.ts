import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createTempDir, writeTreeFiles } from '@zgeoff/testing/fs';
import { $ } from 'bun';
import { startStubBoxxyServer } from '../test-utils/start-stub-boxxy-server.ts';
import { formatNoAnswerMessage } from './format-no-answer-message.ts';

interface PutSnapshot {
  readonly commandLines: readonly string[];
  readonly tempFiles: readonly { readonly path: string; readonly text: string }[];
}

async function setupTest() {
  const scriptPath = join(import.meta.dir, 'put-deployment.ts');
  const repo = createTempDir('put-deployment-repo');
  const origin = createTempDir('put-deployment-origin');
  const scriptTemp = createTempDir('put-deployment-tmp');
  const putSnapshots: PutSnapshot[] = [];

  // While the CLI waits on the put, record what a reader of the runner could see: the command
  // lines that name the script's temp folder, and every file in that folder.
  const server = startStubBoxxyServer({
    onPut: async () => {
      const processes = await $`ps -A -o args=`.text();
      const entries = await readdir(scriptTemp.path, { recursive: true, withFileTypes: true });

      const tempFiles = await Promise.all(
        entries
          .filter((candidate) => candidate.isFile())
          .map(async (entry) => {
            const path = join(entry.parentPath, entry.name);

            return { path: relative(scriptTemp.path, path), text: await Bun.file(path).text() };
          }),
      );

      putSnapshots.push({
        commandLines: processes.split('\n').filter((line) => line.includes(scriptTemp.path)),
        tempFiles,
      });
    },
  });

  await $`git init --quiet --bare`.cwd(origin.path);
  await $`git init --quiet`.cwd(repo.path);
  await $`git remote add origin ${origin.path}`.cwd(repo.path);

  return {
    repo,
    server,
    scriptTemp,
    putSnapshots,
    writeFiles: (files: Record<string, string>) => writeTreeFiles(repo.path, files),

    // commits every file, and pushes the commit as the tip of main
    commitAll: async () => {
      await $`git add .`.cwd(repo.path);

      await $`git -c user.name=tester -c user.email=tester@example.com -c commit.gpgsign=false commit --quiet --allow-empty -m test`.cwd(
        repo.path,
      );

      await $`git push --quiet --force origin HEAD:refs/heads/main`.cwd(repo.path);

      const head = await $`git rev-parse HEAD`.cwd(repo.path).text();

      return head.trim();
    },
    checkOut: async (commit: string) => {
      await $`git checkout --quiet ${commit}`.cwd(repo.path);
    },
    runPut: async (env: Record<string, string>) => {
      const put = Bun.spawn([process.execPath, scriptPath], {
        cwd: repo.path,
        env: { PATH: process.env['PATH'] ?? '', TMPDIR: scriptTemp.path, ...env },
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [stdout, stderr, exitCode] = await Promise.all([
        put.stdout.text(),
        put.stderr.text(),
        put.exited,
      ]);

      return { exitCode, stdout, stderr };
    },
  };
}

test("it puts the deployment's tracked files under the commit, and prints the server's answer", async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({
    'README.md': '# a kettle\n',
    'deployment/deployment.ts': 'export default {};\n',
    'deployment/prompts/triage.md': 'Triage the item.\n',
  });

  const commit = await ctx.commitAll();

  await ctx.writeFiles({ 'deployment/notes.md': 'not committed\n' });

  const result = await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout: '{"hash":"version-1","manifest":{}}\n',
    stderr: '',
  });

  expect(ctx.server.puts).toStrictEqual([
    {
      authorization: 'Bearer deploy-token-1',
      body: {
        json: {
          commit,
          files: {
            'deployment.ts': 'export default {};\n',
            'prompts/triage.md': 'Triage the item.\n',
          },
        },
      },
    },
  ]);
});

test('it passes the token to the CLI only through the environment, never its arguments or a file', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default {};\n' });

  const commit = await ctx.commitAll();

  await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect(ctx.putSnapshots).toStrictEqual([
    {
      commandLines: [
        expect.stringMatching(
          /^\S+ \S+\/deployment\/node_modules\/\.bin\/boxxy versions put --input-file \S+\/deployment-put-\w+\/input\.json$/u,
        ),
      ],
      tempFiles: [
        {
          path: expect.stringMatching(/^deployment-put-\w+\/input\.json$/u),
          text: JSON.stringify({ commit, files: { 'deployment.ts': 'export default {};\n' } }),
        },
      ],
    },
  ]);

  const filesHoldingToken =
    await $`grep -rl --exclude-dir=.git deploy-token-1 ${ctx.repo.path} ${ctx.scriptTemp.path}`
      .nothrow()
      .text();

  expect(filesHoldingToken).toBe('');
});

test('it puts nothing, and passes, when main has moved on from the checked-out commit', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default {};\n' });

  const older = await ctx.commitAll();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default { kettle: true };\n' });

  const newer = await ctx.commitAll();

  await ctx.checkOut(older);

  const result = await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout: `main has moved on to ${newer}, so this run puts nothing: the run of that commit puts it\n`,
    stderr: '',
  });

  expect(ctx.server.puts).toStrictEqual([]);
});

test('it fails, and puts nothing, when origin has no main', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default {};\n' });
  await $`git add .`.cwd(ctx.repo.path);

  await $`git -c user.name=tester -c user.email=tester@example.com -c commit.gpgsign=false commit --quiet -m test`.cwd(
    ctx.repo.path,
  );

  const result = await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect({ exitCode: result.exitCode, puts: ctx.server.puts }).toStrictEqual({
    exitCode: 1,
    puts: [],
  });
});

test('it refuses to put, naming the file, when the deployment tracks a file named __proto__', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({
    'deployment/deployment.ts': 'export default {};\n',
    'deployment/__proto__': 'a kettle\n',
  });

  await ctx.commitAll();

  const result = await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: '',
    stderr:
      'boxxy drops a file at deployment/__proto__ from a version: rename the file, then push again\n',
  });

  expect(ctx.server.puts).toStrictEqual([]);
});

test('it fails with the refusal, and never prints the token, when the server refuses the put', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default {};\n' });
  await ctx.commitAll();

  ctx.server.answerPuts('refuse');

  const result = await ctx.runPut({ BOXXY_URL: ctx.server.url, BOXXY_TOKEN: 'deploy-token-1' });

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: '',
    stderr: expect.stringContaining('"code":"version_refused"'),
  });

  expect(result.stdout + result.stderr).not.toContain('deploy-token-1');
});

test.each([
  { missing: 'BOXXY_URL', state: 'unset', env: { BOXXY_TOKEN: 'deploy-token-1' } },
  { missing: 'BOXXY_URL', state: 'empty', env: { BOXXY_URL: '', BOXXY_TOKEN: 'deploy-token-1' } },
  { missing: 'BOXXY_TOKEN', state: 'unset', env: { BOXXY_URL: 'http://127.0.0.1:9' } },
  {
    missing: 'BOXXY_TOKEN',
    state: 'empty',
    env: { BOXXY_URL: 'http://127.0.0.1:9', BOXXY_TOKEN: '' },
  },
])('it refuses to put, naming $missing, when it is $state', async (row) => {
  const ctx = await setupTest();

  await ctx.writeFiles({ 'deployment/deployment.ts': 'export default {};\n' });
  await ctx.commitAll();

  const result = await ctx.runPut(row.env);

  expect(result).toStrictEqual({
    exitCode: 2,
    stdout: '',
    stderr: `${row.missing} is not set: set it in the release environment\n`,
  });
});

test('it names only the host of a server that never answers, without its credential, path or query', () => {
  const message = formatNoAnswerMessage(
    'https://deployer:secret-1@boxxy.tail1234.ts.net:8443/api/versions?token=secret-2',
    { tries: 30, lastFailure: 'ECONNREFUSED', waitedMs: 61_000 },
  );

  expect(message).toBe(
    'the boxxy server at boxxy.tail1234.ts.net:8443 did not answer after 30 tries over 61 seconds, and the last try failed with ECONNREFUSED\n',
  );
});

test.each(['secret-1', 'boxxy.tail1234.ts.net:8443'])(
  'it names BOXXY_URL without its value when %p is not a URL with a host',
  (serverURL) => {
    const message = formatNoAnswerMessage(serverURL, {
      tries: 30,
      lastFailure: 'TypeError',
      waitedMs: 0,
    });

    expect(message).toBe(
      'the boxxy server at BOXXY_URL, which is not a URL with a host, did not answer after 30 tries over 0 seconds, and the last try failed with TypeError\n',
    );
  },
);

test('it gives the error of the last try of a server that never answers', () => {
  const message = formatNoAnswerMessage('http://127.0.0.1:9', {
    tries: 30,
    lastFailure: 'TimeoutError',
    waitedMs: 208_400,
  });

  expect(message).toBe(
    'the boxxy server at 127.0.0.1:9 did not answer after 30 tries over 208 seconds, and the last try failed with TimeoutError\n',
  );
});

test('it gives the total seconds a server that never answers was waited for, rounded', () => {
  const message = formatNoAnswerMessage('http://127.0.0.1:9', {
    tries: 30,
    lastFailure: 'ECONNREFUSED',
    waitedMs: 58_600,
  });

  expect(message).toBe(
    'the boxxy server at 127.0.0.1:9 did not answer after 30 tries over 59 seconds, and the last try failed with ECONNREFUSED\n',
  );
});
