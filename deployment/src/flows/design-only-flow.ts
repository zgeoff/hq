import { defineFlow, end, hold } from '@boxxy/kit';
import { z } from 'zod';
import { investigationV2 } from '../recipes/investigation-v2.ts';
import { planV2 } from '../recipes/plan-v2.ts';
import { design } from '../steps/design.ts';
import { openItem } from '../steps/open-item.ts';
import { buildInput } from './build-input.ts';
import { buildWaitedFiling } from './build-waited-filing.ts';
import { designWantedReport, designedMessage, toJsonl } from './constants.ts';
import { getItemText } from './get-item-text.ts';
import { readSteeringMessage } from './read-steering-message.ts';

const designOnlyInput = buildInput.pick({
  repo: true,
  designMode: true,
  body: true,
  acceptance: true,
  waitsFor: true,
});

const reports = {
  designWanted: designWantedReport,

  // what the owner picks from: the parts and follow-ups the design suggests, none of them filed
  followUps: z.object({
    location: z.string().nullable(),
    parts: design.outcomes.designed.shape.parts,
    followUps: z.array(openItem),
  }),
};

// A `design` item runs the plan recipe and an `investigation` item the investigation recipe, each on
// the design step. The item ends with the design, and files nothing.
export const designOnlyFlow = defineFlow({
  name: 'design-only',
  input: designOnlyInput,
  steps: { plan: design, investigation: design },
  recipes: { plan: planV2, investigation: investigationV2 },
  reports,
  receives: { designed: designedMessage },
  reporters: { designWanted: toJsonl, followUps: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, steps, tools) {
    for (const waited of item.fields.waitsFor) {
      await tools.items.file(waited.type, waited.key, buildWaitedFiling(waited.filing));
    }

    if (item.fields.designMode === 'attended') {
      tools.reports.designWanted.send('design-wanted', {
        title: item.title,
        repo: item.fields.repo,
        body: getItemText(item),
        acceptance: item.fields.acceptance,
        reply: 'designed',
      });

      const received = await readSteeringMessage(() => tools.messages.next('designed'));

      tools.reports.followUps.send('follow-ups', {
        location: received.location,
        parts: [],
        followUps: [],
      });

      return end('designed', received);
    }

    const step = item.type === 'investigation' ? steps.investigation : steps.plan;

    const ran = await step.start('design', {
      repo: item.fields.repo,
      title: item.title,
      body: getItemText(item),
      acceptance: item.fields.acceptance,
    });

    if (ran.outcome !== 'designed') {
      return hold(`design ${ran.outcome}`, { retry: 'design' });
    }

    const suggestions = {
      location: ran.value.location,
      parts: ran.value.parts,
      followUps: ran.value.followUps,
    };

    tools.reports.followUps.send('follow-ups', suggestions);

    return end('designed', { text: ran.value.text, ...suggestions });
  },
});
