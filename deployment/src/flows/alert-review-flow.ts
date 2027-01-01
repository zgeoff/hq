import { defineFlow, end } from '@boxxy/kit';
import { z } from 'zod';
import { alertReviewInput } from './alert-review-input.ts';
import { toJsonl } from './constants.ts';
import { readSteeringMessage } from './read-steering-message.ts';

const reports = { question: z.object({ question: z.string(), reply: z.literal('answer') }) };
const receives = { answer: z.object({ answer: z.string().trim().min(1) }) };

const reviewAcceptance = [
  'Each rule that this review and the one before it both found firing with nobody acting is rewritten or deleted, and the pull request cites the counts of both reviews for it.',
  'Each rule whose silence was renewed is rewritten or deleted, and the pull request names the silence.',
];

// Asks Stu for the count of alerts he brought the owner in the month, the one count only his atc
// message history holds, then files the review's work in the rules' repo as a chore, and ends.
export const alertReviewFlow = defineFlow({
  name: 'alert-review',
  input: alertReviewInput,
  steps: {},
  recipes: {},
  reports,
  receives,
  reporters: { question: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, _steps, tools) {
    const month = item.fields.month;

    tools.reports.question.send('question/1', {
      question: `How many alerts did you bring the owner in ${month}, by your atc message history? Answer with the count and the alert names.`,
      reply: 'answer',
    });

    // boxxy refuses a blank answer at its schema, and a history recorded before then holds one
    const received = await readSteeringMessage(
      () => tools.messages.next('answer'),
      (value) => value.answer.trim() !== '',
    );

    tools.items.file('chore', `${item.key}/chore`, {
      title: item.title,
      body: `${item.body}
Alerts Stu brought the owner in ${month}, by his own count: ${received.answer}

Rewrite or delete, in one pull request in ${item.fields.repo}, each rule that this review and the
review of the month before both found firing with nobody acting, and each rule whose silence was
renewed. The review marks a silence that renews an earlier one Grafana still holds; compare its
silences with those of the review before for one whose first silence has expired. Read the review
before this one as the boxxy item \`alert-review/<month>\` of the month before. Keep what reaches the owner at 0 on a normal day and at most 2 a week, counting every post
to the backup channel. When no rule needs a change, end with \`blocked\` and say so: the chore then
ends without asking the owner.
`,
      fields: {
        repo: item.fields.repo,
        tell: false,
        designMode: 'agent',
        acceptance: reviewAcceptance,
        waitsFor: [],
        rollout: null,
        endsUnresolved: true,
      },
    });

    return end('filed');
  },
});
