import { z } from 'zod';

// A refinement, not a regex: a regex writes `pattern` into the outcome's JSON Schema, which boxxy
// refuses as a narrowing of a live outcome. A refinement leaves the JSON Schema a bare string.
export const commitSha = z.string().refine((value) => /^[0-9a-f]{40}$/u.test(value), {
  message:
    'Give the full 40-character lowercase commit sha, as `git rev-parse HEAD` prints it, not a short sha.',
});
