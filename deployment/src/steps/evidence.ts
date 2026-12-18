import { z } from 'zod';
import { commitSha } from './commit-sha.ts';

export const evidence = z.object({
  criterion: z.string(),

  // `check` stays because boxxy refuses a live outcome that narrows; no prompt offers it
  kind: z
    .enum(['test', 'live-check', 'check'])
    .describe('`test` for a test, `live-check` for anything else you ran or read. Never `check`.'),
  ref: z
    .string()
    .describe(
      "What you checked: a test's file and name, a command, a page, a doc's file and section, or a feature's name.",
    ),

  // optional because an outcome recorded under an earlier version holds none
  observed: z.string().optional().describe('What you saw. Always fill it in.'),
  commit: commitSha,
});
