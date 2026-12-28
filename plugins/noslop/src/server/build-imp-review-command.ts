import type { z } from 'zod';
import type { review } from '../review.ts';
import { buildCodexAuth } from './build-codex-auth.ts';
import type { ImpCommand } from './types.ts';

// The repo is `$1` and noslop's arguments follow, so the script holds nothing of the run. impd
// refuses an exec whose environment names a variable it sets, so the script sets Claude's
// placeholder itself, where impd left none.
const script = `set -e
work=$(mktemp -d)
export CODEX_HOME="$work/codex"
[ -n "$CLAUDE_CODE_OAUTH_TOKEN" ] || export CLAUDE_CODE_OAUTH_TOKEN=placeholder
export GIT_TERMINAL_PROMPT=0
mkdir "$CODEX_HOME"
if [ -n "$NOSLOP_CODEX_AUTH" ]; then
  printf '%s' "$NOSLOP_CODEX_AUTH" > "$CODEX_HOME/auth.json"
  unset NOSLOP_CODEX_AUTH
fi
git clone --quiet "https://github.com/$1.git" "$work/repo"
cd "$work/repo"
shift
exec noslop review "$@"
`;

// noslop refuses a head beside `--pr`, so the command names none. `--report json` overrides any
// reporter the repo's config names, so the review in the imp posts nothing.
export function buildImpReviewCommand(
  input: z.output<typeof review.input>,
  accountID: string | null,
): ImpCommand {
  const repo = input.pullRequest.repo;

  return {
    argv: [
      'sh',
      '-c',
      script,
      'noslop-imp',
      repo,
      '--pr',
      String(input.pullRequest.number),
      '--repo',
      repo,
      ...(input.fixes ? ['--fixes-only'] : []),
      '--report',
      'json',
      '--json',
    ],
    env: accountID === null ? {} : { NOSLOP_CODEX_AUTH: buildCodexAuth(accountID) },
  };
}
