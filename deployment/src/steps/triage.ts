import { defineStep } from '@boxxy/kit';
import { z } from 'zod';
import { designMode } from './design-mode.ts';
import { friction } from './friction.ts';
import { openItem } from './open-item.ts';
import { pullRequest } from './pull-request.ts';
import { waited } from './waited.ts';

const input = z.object({
  repo: z.string(),

  // the `owner/name` repos boxxy manages; boxxy builds in no other repo
  managedRepos: z.array(z.string()),
  title: z.string(),
  body: z.string(),
  designMode,
  answer: z.string().nullable(),
});

const itemType = z.enum([
  'bug',
  'feature',
  'improvement',
  'chore',
  'refactor',
  'perf',
  'hillclimb',
  'design',
  'investigation',
]);

const accepted = z.object({
  type: itemType,
  designMode,
  body: z.string(),
  acceptance: z.array(z.string()),
  waitsFor: z.array(waited),
  friction,
});

const duplicate = z.object({
  of: z.string(),

  // optional because an outcome recorded under an earlier version holds none
  adds: z
    .string()
    .optional()
    .describe('What this request says that the item in `of` lacks. Empty when it adds nothing.'),
  friction,
});

const declined = z.object({ reason: z.string(), pullRequest, friction });
const needsOwner = z.object({ question: z.string(), friction });
const split = z.object({ parts: z.array(openItem), friction });

export const triage = defineStep({
  name: 'triage',
  input,
  outcomes: { accepted, duplicate, declined, 'needs-owner': needsOwner, split },
});
