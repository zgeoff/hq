import { defineFlow, end, hold } from '@boxxy/kit';
import { z } from 'zod';
import planAttendedPrompt from '../../prompts/plan-attended-v2.md' with { type: 'text' };
import { investigationV2 } from '../recipes/investigation-v2.ts';
import { planV3 } from '../recipes/plan-v3.ts';
import { design } from '../steps/design.ts';
import { openItem } from '../steps/open-item.ts';
import { buildInput } from './build-input.ts';
import { buildWaitedFiling } from './build-waited-filing.ts';
import {
  attendedDesignMessage,
  attendedDesignOutcome,
  designWantedReport,
  designedMessage,
  toJsonl,
} from './constants.ts';
import { fileDesign } from './file-design.ts';
import { fillAttendedPrompt } from './fill-attended-prompt.ts';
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

const designedItem = 'item';

// A `design` item runs the plan recipe and an `investigation` item the investigation recipe, each on
// the design step. The item ends with the design. An agent's design only suggests its parts and follow-ups; an attended design
// files them, because the owner approved each in the session.
export const designOnlyFlow = defineFlow({
  name: 'design-only',
  input: designOnlyInput,
  steps: { plan: design, investigation: design },
  recipes: { plan: planV3, investigation: investigationV2 },
  reports,
  receives: { attendedDesign: attendedDesignMessage, designed: designedMessage },
  reporters: { designWanted: toJsonl, followUps: toJsonl },
  facts: { 'item.held': [toJsonl] },
  async run(item, steps, tools) {
    for (const waited of item.fields.waitsFor) {
      await tools.items.file(waited.type, waited.key, buildWaitedFiling(waited.filing));
    }

    if (item.fields.designMode === 'attended') {
      const text = getItemText(item);

      tools.reports.designWanted.send('design-session', {
        item: item.key,
        title: item.title,
        repo: item.fields.repo,
        prompt: fillAttendedPrompt(planAttendedPrompt, {
          item: item.key,
          repo: item.fields.repo,
          title: item.title,
          body: text,
          acceptance: item.fields.acceptance,
        }),
        reply: 'attendedDesign',
      });

      // an item that only designs has no build to wait on a part, and no part to wait on it, so a
      // design whose part links the item is skipped, as a message from any other caller is
      const sent = await readSteeringMessage(
        () => tools.messages.next('attendedDesign'),
        (message) => !(message.parts ?? []).some((part) => hasItemLink(part)),
      );

      const received = attendedDesignOutcome.parse(sent);

      if (received.outcome === 'dropped') {
        return end('dropped', { reason: received.reason });
      }

      // the owner approved each part and follow-up in the session, so boxxy files them
      const { body: _, ...itemFields } = item.fields;

      await fileDesign(
        {
          key: item.key,
          type: item.type,
          title: item.title,
          text,
          repo: item.fields.repo,
          tell: false,
          fields: itemFields,
        },
        received,
        tools.items,
      );

      const filed = {
        location: received.location,
        parts: received.parts,
        followUps: received.followUps,
      };

      tools.reports.followUps.send('follow-ups', filed);

      return end('designed', { text: received.text, ...filed });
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

interface PartLinks {
  readonly blocks: readonly string[];
  readonly blockedBy: readonly string[];
}

function hasItemLink(part: PartLinks): boolean {
  return part.blocks.includes(designedItem) || part.blockedBy.includes(designedItem);
}
