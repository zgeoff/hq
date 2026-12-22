import { defineFlow, end } from '@boxxy/kit';
import type { FlowItem, FlowTools, Outcome } from '@boxxy/kit';
import { z } from 'zod';
import { managedRepos } from '../policy/constants.ts';
import { triageV3 } from '../recipes/triage-v3.ts';
import { triage } from '../steps/triage.ts';
import { toJsonl } from './constants.ts';
import { ideaInput } from './idea-input.ts';
import { ignoreRejection } from './ignore-rejection.ts';
import { readSteeringMessage } from './read-steering-message.ts';

const reports = { question: z.object({ question: z.string(), reply: z.literal('answer') }) };
const receives = { answer: z.object({ answer: z.string() }) };

export const ideaFlow = defineFlow({
  name: 'idea',
  input: ideaInput,
  steps: { triage },
  recipes: { triage: triageV3 },
  reports,
  receives,
  reporters: { question: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, steps, tools) {
    let answer: string | null = null;

    for (let round = 1; ; round += 1) {
      const triaged = await steps.triage.start(
        `triage/${round}`,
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

// Files what triage made of the idea, without waiting on it: the idea ends now, whatever the new
// items do.
function fileTriaged(
  item: IdeaItem,
  triaged: Triaged,
  tools: FlowTools<typeof reports, typeof receives>,
) {
  if (triaged.outcome === 'accepted') {
    const accepted = triaged.value;

    ignoreRejection(
      tools.items.file(accepted.type, `${item.key}/${accepted.type}`, {
        title: item.title,
        body: accepted.body,
        fields: {
          repo: item.fields.repo,
          tell: item.fields.tell,
          designMode: accepted.designMode,
          acceptance: accepted.acceptance,
          waitsFor: accepted.waitsFor,
          rollout: null,
        },
      }),
      'filing never rejects, and the flow does not wait for the filed item to end',
    );

    return end('accepted');
  }

  if (triaged.outcome === 'split') {
    for (const [index, part] of triaged.value.parts.entries()) {
      ignoreRejection(
        tools.items.file('idea', `${item.key}/part-${index + 1}`, {
          title: part.title,
          body: part.body,
          fields: {
            repo: part.repo ?? item.fields.repo,
            tell: item.fields.tell,
            designMode: item.fields.designMode,
          },
        }),
        'filing never rejects, and the flow does not wait for the filed item to end',
      );
    }

    return end('split');
  }

  if (triaged.outcome === 'duplicate') {
    return end('duplicate', { of: triaged.value.of, adds: triaged.value.adds ?? '' });
  }

  return end('declined', { reason: triaged.value.reason, pullRequest: triaged.value.pullRequest });
}
