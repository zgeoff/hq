import type { ReporterBinding } from '@boxxy/kit';
import { jsonlFile } from '@boxxy/reporter-jsonl';
import { z } from 'zod';

// Every report and every hold goes to the JSONL reporter's file, where the owner reads it.
export const toJsonl: ReporterBinding = { via: jsonlFile, settings: {} };
const lines = z.array(z.string());

// the report that asks the owner for an attended design, and the message that answers it
export const designWantedReport = z.object({
  title: z.string(),
  repo: z.string(),
  body: z.string(),
  acceptance: lines,
  reply: z.literal('designed'),
});

export const designedMessage = z.object({ location: z.string(), acceptance: lines });

// The repos boxxy manages, which triage reads to send work in any other repo to the owner. Keep it
// equal to the repo list in zgeoff/cloud's boxxy stack config, which the server install reads as
// BOXXY_REPOS: the deployment can't read the server's settings.
export const managedRepos: readonly string[] = [
  'zgeoff/atc',
  'zgeoff/auto-mode',
  'zgeoff/boxxy',
  'zgeoff/cloud',
  'zgeoff/dotfiles',
  'zgeoff/hq',
  'zgeoff/impz',
  'zgeoff/mindbutter',
  'zgeoff/nixie',
  'zgeoff/noslop',
  'zgeoff/pepys',
  'zgeoff/skills',
  'zgeoff/stu',
  'zgeoff/tools',
  'zgeoff/vers',
  'zgeoff/wringer',
];
