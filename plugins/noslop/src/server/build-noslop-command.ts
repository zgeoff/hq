import type { z } from 'zod';
import type { review } from '../review.ts';

// noslop refuses a head beside `--pr`, so the command names none. noslop runs the reporters its
// config lists, which by default post nothing, so the command names the GitHub reporter. Without
// `--fixes-only`, it reads only the files that changed since its last review, or all of them.
export function buildNoslopCommand(input: z.output<typeof review.input>): readonly string[] {
  return [
    'noslop',
    'review',
    '--pr',
    String(input.pullRequest.number),
    '--repo',
    input.pullRequest.repo,
    ...(input.fixes ? ['--fixes-only'] : []),
    '--report',
    'github',
    '--json',
  ];
}
