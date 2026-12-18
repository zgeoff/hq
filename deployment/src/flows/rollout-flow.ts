import { defineFlow, end } from '@boxxy/kit';
import type { ItemEnd } from '@boxxy/kit';
import { z } from 'zod';
import { pullRequest } from '../steps/pull-request.ts';
import { toJsonl } from './constants.ts';
import { rolloutInput } from './rollout-input.ts';

const flaggedValue = z.object({ pullRequest, note: z.string() });
const flaggedRepo = flaggedValue.extend({ repo: z.string() });
const endedRepo = z.object({ repo: z.string(), reason: z.string() });

const summary = z.object({
  merged: z.array(z.string()),
  flagged: z.array(flaggedRepo),
  ended: z.array(endedRepo),
});

// A rollout files one child per repo, waits for every child to end, and reports once. A child that
// holds keeps the rollout waiting, and its own hold reaches the owner.
export const rolloutFlow = defineFlow({
  name: 'rollout',
  input: rolloutInput,
  steps: {},
  recipes: {},
  reports: { summary },
  reporters: { summary: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, _steps, tools) {
    const change = item.fields.change;

    const children = await Promise.all(
      [...new Set(item.fields.repos)].map(async (repo) => {
        const ended = await tools.items.file(item.fields.childType, `${item.key}/${repo}`, {
          title: change.title,
          body: change.body,
          fields: {
            repo,
            tell: false,
            designMode: 'agent',
            acceptance: change.acceptance,
            waitsFor: [],
            rollout: item.key,
          },
        });

        return { repo, ended };
      }),
    );

    tools.reports.summary.send('summary', collectSummary(children));

    return end('reported');
  },
});

interface ChildEnd {
  readonly repo: string;
  readonly ended: ItemEnd;
}

function collectSummary(children: readonly ChildEnd[]): z.output<typeof summary> {
  const collected: z.output<typeof summary> = { merged: [], flagged: [], ended: [] };

  for (const child of children) {
    const flagged = flaggedValue.safeParse(child.ended.value);

    if (child.ended.reason === 'merged') {
      collected.merged.push(child.repo);
    } else if (child.ended.reason === 'flagged' && flagged.success) {
      collected.flagged.push({ repo: child.repo, ...flagged.data });
    } else {
      collected.ended.push({ repo: child.repo, reason: child.ended.reason });
    }
  }

  return collected;
}
