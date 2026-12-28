import { expect, onTestFinished, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildImpReviewCommand } from './build-imp-review-command.ts';

// A temp folder with a `git` that makes the folder it would clone into, and a `noslop` that prints
// its arguments, the sign-in Codex would read, and Claude's token.
async function setupTest() {
  const folder = await mkdtemp(path.join(tmpdir(), 'noslop-imp-command-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const scripts = {
    git: 'for last; do :; done; mkdir "$last"',
    noslop:
      'echo "$*"; cat "$CODEX_HOME/auth.json" 2>/dev/null; echo; echo "$CLAUDE_CODE_OAUTH_TOKEN"',
  };

  for (const [name, script] of Object.entries(scripts)) {
    const file = path.join(folder, name);

    await Bun.write(file, `#!/bin/sh\n${script}\n`);

    await chmod(file, 0o755);
  }

  return {
    input: {
      pullRequest: { repo: 'acme/kettle', number: 12 },
      head: '2222222222222222222222222222222222222222',
      earlierHead: null,
      fixes: true,
    },
    run: async (argv: readonly string[], env: Readonly<Record<string, string>>) => {
      const child = Bun.spawn([...argv], {
        env: { PATH: `${folder}:/usr/bin:/bin`, TMPDIR: folder, ...env },
        stdout: 'pipe',
      });

      const stdout = await new Response(child.stdout).text();

      return { code: await child.exited, stdout };
    },
  };
}

test("it runs noslop in the clone, with the sign-in and Claude's placeholder", async () => {
  const ctx = await setupTest();

  const command = buildImpReviewCommand(ctx.input, 'account-kettle');

  const ran = await ctx.run(command.argv, command.env);

  expect(ran).toStrictEqual({
    code: 0,
    stdout: `review --pr 12 --repo acme/kettle --fixes-only --report json --json\n${command.env['NOSLOP_CODEX_AUTH']}\nplaceholder\n`,
  });
});

test('it writes no sign-in without an account, and keeps a token impd set', async () => {
  const ctx = await setupTest();

  const command = buildImpReviewCommand(ctx.input, null);

  const ran = await ctx.run(command.argv, { CLAUDE_CODE_OAUTH_TOKEN: 'from-impd' });

  expect(ran).toStrictEqual({
    code: 0,
    stdout: 'review --pr 12 --repo acme/kettle --fixes-only --report json --json\n\nfrom-impd\n',
  });
});
