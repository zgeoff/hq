import { defineFlow, end } from '@boxxy/kit';
import type { FlowItem, FlowTools, Outcome } from '@boxxy/kit';
import { z } from 'zod';
import { managedRepos } from '../policy/constants.ts';
import { triageV4 } from '../recipes/triage-v4.ts';
import { triage } from '../steps/triage.ts';
import { toJsonl } from './constants.ts';
import { describeDeadRun } from './describe-dead-run.ts';
import { ideaInput } from './idea-input.ts';
import { readSteeringMessage } from './read-steering-message.ts';

const reports = { question: z.object({ question: z.string(), reply: z.literal('answer') }) };
const receives = { answer: z.object({ answer: z.string() }) };

export const ideaFlow = defineFlow({
  name: 'idea',
  input: ideaInput,
  steps: { triage },
  recipes: { triage: triageV4 },
  reports,
  receives,
  reporters: { question: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, steps, tools) {
    let answer: string | null = null;

    for (let round = 1; ; round += 1) {
      const key = `triage/${round}`;

      const run = steps.triage.start(
        key,
        {
          repo: item.fields.repo,
          managedRepos: [...managedRepos],
          title: item.title,
          body: item.body,
          designMode: item.fields.designMode,
          answer,
        },
        { continues: round > 1 ? `triage/${round - 1}` : null },
      );

      // a held idea stays live, so its source would file nothing more for the same break
      const dead = item.fields.endsUnresolved ? describeDeadRun(run.state(), key) : null;

      if (dead !== null) {
        return end('unresolved', { cause: dead });
      }

      const triaged = await run;

      if (triaged.outcome !== 'needs-owner') {
        return fileTriaged(item, triaged, tools);
      }

      tools.reports.question.send(`question/${round}`, {
        question: triaged.value.question,
        reply: 'answer',
      });

      const received = await readSteeringMessage(() => tools.messages.next('answer'));

      answer = received.answer;
    }
  },
});

type IdeaItem = FlowItem<z.output<typeof ideaInput>>;

type Triaged = Exclude<Outcome<typeof triage>, { readonly outcome: 'needs-owner' }>;

// Files what triage made of the idea. The idea ends at once, whatever the new items do, unless it
// ends unresolved: then it stays live until they end, so the source that filed it still sees it.
async function fileTriaged(
  item: IdeaItem,
  triaged: Triaged,
  tools: FlowTools<typeof reports, typeof receives>,
) {
  if (triaged.outcome === 'accepted') {
    const accepted = triaged.value;

    const filed = tools.items.file(accepted.type, `${item.key}/${accepted.type}`, {
      title: item.title,
      body: accepted.body,
      fields: {
        repo: item.fields.repo,
        tell: item.fields.tell,
        designMode: accepted.designMode,
        acceptance: accepted.acceptance,
        waitsFor: accepted.waitsFor,
        rollout: null,
        urgent: accepted.urgent ?? item.fields.urgent,
        endsUnresolved: item.fields.endsUnresolved,
      },
    });

    if (item.fields.endsUnresolved) {
      await filed;
    }

    return end('accepted');
  }

  if (triaged.outcome === 'split') {
    // every part is filed before the idea waits on any, so no part waits for another to end
    const filed = triaged.value.parts.map((part, index) =>
      tools.items.file('idea', `${item.key}/part-${index + 1}`, {
        title: part.title,
        body: part.body,
        fields: {
          repo: part.repo ?? item.fields.repo,
          tell: item.fields.tell,
          designMode: item.fields.designMode,
          urgent: item.fields.urgent,
          endsUnresolved: item.fields.endsUnresolved,
        },
      }),
    );

    if (item.fields.endsUnresolved) {
      await Promise.all(filed);
    }

    return end('split');
  }

  if (triaged.outcome === 'duplicate') {
    return end('duplicate', { of: triaged.value.of, adds: triaged.value.adds ?? '' });
  }

  return end('declined', { reason: triaged.value.reason, pullRequest: triaged.value.pullRequest });
}
