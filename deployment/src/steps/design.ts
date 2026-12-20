import { defineStep } from '@boxxy/kit';
import { z } from 'zod';
import { managedRepos } from '../policy/constants.ts';
import { friction } from './friction.ts';
import { openItem } from './open-item.ts';

const lines = z.array(z.string());

const input = z.object({
  repo: z.string(),
  title: z.string(),
  body: z.string(),
  acceptance: lines,
});

const part = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u),
  title: z.string(),
  body: z.string(),
  acceptance: lines,
  blocks: lines,
  blockedBy: lines,

  // the repo the part belongs in, or null for the item's own; no default, so stored outcomes still parse
  repo: z
    .string()
    .nullable()
    .optional()
    .refine((repo) => repo === null || repo === undefined || isManagedRepo(repo), {
      message: 'a part may name only a repo that boxxy manages',
    }),
});

const parts = z.array(part).superRefine((list, ctx) => {
  for (const issue of collectPartIssues(list)) {
    ctx.addIssue({ code: 'custom', path: [...issue.path], message: issue.message });
  }
});

const designed = z.object({
  text: z.string(),
  location: z.string().nullable(),
  acceptance: lines,
  risks: lines,
  parts,
  followUps: z.array(openItem),
  friction,
});

const blocked = z.object({ reason: z.string(), friction });
const abandoned = z.object({ reason: z.string(), friction });

export const design = defineStep({
  name: 'design',
  input,
  outcomes: { designed, blocked, abandoned },
});

// compared without case, as the atc worker does
function isManagedRepo(repo: string): boolean {
  return managedRepos.some((managed) => managed.toLowerCase() === repo.toLowerCase());
}

interface PartIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

const designedItem = 'item';

type Part = z.infer<typeof part>;

function collectPartIssues(list: readonly Part[]): PartIssue[] {
  const issues: PartIssue[] = [];

  const keys = new Set<string>();

  for (const [index, { key }] of list.entries()) {
    if (key === designedItem) {
      issues.push({ path: [index, 'key'], message: `"${designedItem}" names the item itself` });
    } else if (keys.has(key)) {
      issues.push({ path: [index, 'key'], message: `another part has the key "${key}"` });
    }

    keys.add(key);
  }

  for (const [index, entry] of list.entries()) {
    for (const field of ['blocks', 'blockedBy'] as const) {
      for (const [linkIndex, name] of entry[field].entries()) {
        if (name !== designedItem && !keys.has(name)) {
          issues.push({
            path: [index, field, linkIndex],
            message: `no part has the key "${name}"`,
          });
        }
      }
    }
  }

  const loop = findLoop(collectWaits(list));

  if (loop !== null) {
    issues.push({ path: [], message: `the links make a loop: ${loop.join(' -> ')}` });
  }

  return issues;
}

function findLoop(waits: ReadonlyMap<string, readonly string[]>): string[] | null {
  const settled = new Set<string>();

  const trail: string[] = [];

  const visit = (key: string): string[] | null => {
    const start = trail.indexOf(key);

    if (start !== -1) {
      return [...trail.slice(start), key];
    }

    if (settled.has(key)) {
      return null;
    }

    trail.push(key);

    for (const next of waits.get(key) ?? []) {
      const loop = visit(next);

      if (loop !== null) {
        return loop;
      }
    }

    trail.pop();
    settled.add(key);

    return null;
  };

  for (const key of waits.keys()) {
    const loop = visit(key);

    if (loop !== null) {
      return loop;
    }
  }

  return null;
}

function collectWaits(list: readonly Part[]): Map<string, string[]> {
  const waits = new Map<string, string[]>();

  const addWait = (first: string, then: string): void => {
    waits.set(first, [...(waits.get(first) ?? []), then]);
  };

  for (const entry of list) {
    for (const name of entry.blocks) {
      addWait(entry.key, name);
    }

    for (const name of entry.blockedBy) {
      addWait(name, entry.key);
    }
  }

  return waits;
}
