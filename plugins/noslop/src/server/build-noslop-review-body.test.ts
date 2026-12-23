import { expect, onTestFinished, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildMockNoslopResult } from '../test-utils/build-mock-noslop-result.ts';
import { startSpawn } from '../test-utils/start-spawn.ts';
import { buildNoslopReviewBody } from './build-noslop-review-body.ts';

async function setupTest() {
  const folder = await mkdtemp(path.join(tmpdir(), 'boxxy-noslop-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return {
    folder,

    // puts a `noslop` on the PATH that runs this shell script
    writeNoslop: async (script: string) => {
      const file = path.join(folder, 'noslop');

      await Bun.write(file, `#!/bin/sh\n${script}\n`);

      await chmod(file, 0o755);
    },
  };
}

test("it gives noslop the configuration's environment and nothing else, on a try too", () => {
  const env = { PATH: '/opt/noslop/bin', NOSLOP_GITHUB_APP_ID: '41' };
  const body = buildNoslopReviewBody({ env }, { spawn: startSpawn });

  expect([body.process.name, body.run.env(null), body.run.env({ id: 'try-1' })]).toStrictEqual([
    'noslop-review',
    env,
    env,
  ]);
});

test('it asks for changes when a clean review leaves an earlier finding open', async () => {
  const ctx = await setupTest();

  // answers the one command it expects, with the App ID from its environment as the reason
  await ctx.writeNoslop(`
    [ "$*" = "check --pr 12 --repo acme/kettle --read-only --json" ] || exit 9
    printf '%s' '{"conclusion":"failure","title":"1 findings are open.","summary":"1 findings are open.\\n- \`aaaaaaaaaaaaaaaa\` The lid opens early: app '"$NOSLOP_GITHUB_APP_ID"'","open":[{"id":"aaaaaaaaaaaaaaaa","title":"The lid opens early","reason":"app '"$NOSLOP_GITHUB_APP_ID"'","answer":null}]}'
    exit 1`);

  const env = { PATH: `${ctx.folder}:/usr/bin:/bin`, NOSLOP_GITHUB_APP_ID: '41' };
  const body = buildNoslopReviewBody({ env }, { spawn: startSpawn });

  const outcome = await body.run.outcome(ctx.folder, {
    code: 0,
    stdout: buildMockNoslopResult(),
    stderr: '',
  });

  expect(outcome).toStrictEqual({
    result: {
      outcome: 'changes-requested',
      value: {
        head: '2222222222222222222222222222222222222222',
        findings: [
          'noslop still holds the finding aaaaaaaaaaaaaaaa open, "The lid opens early": app 41. Reply in its thread on the pull request with an answer noslop takes.',
        ],
      },
    },
    usage: { kind: 'reported', models: [], cost: null },
  });
});
