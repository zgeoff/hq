import { z } from 'zod';
import { commitSha } from './commit-sha.ts';

export const evidence = z.object({
  criterion: z.string(),
  kind: z.enum(['test', 'live-check', 'check']),
  ref: z.string(),
  commit: commitSha,
});
