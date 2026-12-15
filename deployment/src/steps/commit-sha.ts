import { z } from 'zod';

export const commitSha = z
  .string()
  .regex(
    /^[0-9a-f]{40}$/u,
    'Give the full 40-character lowercase commit sha, as `git rev-parse HEAD` prints it, not a short sha.',
  );
