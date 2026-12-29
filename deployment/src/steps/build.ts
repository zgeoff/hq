import { defineStep } from '@boxxy/kit';
import { z } from 'zod';
import { commitSha } from './commit-sha.ts';
import { evidence } from './evidence.ts';
import { friction } from './friction.ts';
import { openItem } from './open-item.ts';
import { pullRequest } from './pull-request.ts';

const lines = z.array(z.string());

const input = z.object({
  repo: z.string(),
  title: z.string(),
  body: z.string(),
  acceptance: lines,
  design: z.string().nullable(),
  findings: lines,
  notes: lines,

  // the branch every build of the item works on, so a retry finds what an earlier attempt pushed
  branch: z.string(),
  timeLimitMinutes: z.number().int(),
});

const built = z.object({
  pullRequest,
  head: commitSha,
  evidence: z.array(evidence),
  openItems: z.array(openItem),
  unusual: z.string().nullable(),

  // what the request got wrong and what was built instead; no default, so stored outcomes still parse
  changedFromRequest: z.string().nullable().optional(),
  friction,
});

const blocked = z.object({
  cause: z.enum([
    'refused-action',
    'missing-evidence',
    'wrong-decision',
    'missing-input',
    'too-big',
    'waiting-for-alert-clear',
  ]),
  reason: z.string(),

  // the pull request it worked on or found; no default, so stored outcomes still parse
  pullRequest: pullRequest.nullable().optional(),
  friction,
});

const abandoned = z.object({ reason: z.string(), friction });

export const build = defineStep({ name: 'build', input, outcomes: { built, blocked, abandoned } });
