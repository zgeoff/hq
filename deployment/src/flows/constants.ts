import type { ReporterBinding } from '@boxxy/kit';
import { jsonlFile } from '@boxxy/reporter-jsonl';
import { z } from 'zod';
import { design } from '../steps/design.ts';

// Every report and every hold goes to the JSONL reporter's file, where the owner reads it.
export const toJsonl: ReporterBinding = { via: jsonlFile, settings: {} };
const lines = z.array(z.string());

// the report that asks for an attended design session, and the message that answers it. The prompt
// is the session's, already filled in for the item.
export const designWantedReport = z.object({
  item: z.string(),
  title: z.string(),
  repo: z.string(),
  prompt: z.string(),
  reply: z.literal('attendedDesign'),
});

// What an attended design session sends back: the design step's own result, so a builder can't tell
// who made the design, or the owner's reason for dropping it.
export const attendedDesignOutcome = z.discriminatedUnion('outcome', [
  design.outcomes.designed.extend({ outcome: z.literal('designed') }),
  z.object({ outcome: z.literal('dropped'), reason: z.string() }),
]);

const designedKeys = Object.keys(design.outcomes.designed.shape);

// A message must be an object, so the union is laid flat: every field is optional, and the check
// below asks for the ones each outcome needs. A flow reads the message through
// `attendedDesignOutcome`.
export const attendedDesignMessage = design.outcomes.designed
  .partial()
  .extend({ outcome: z.enum(['designed', 'dropped']), reason: z.string().optional() })
  .superRefine((value, ctx) => {
    const wanted = value.outcome === 'dropped' ? ['reason'] : designedKeys;
    const given: Record<string, unknown> = value;

    for (const key of wanted) {
      if (given[key] === undefined) {
        ctx.addIssue({ code: 'custom', path: [key], message: `${value.outcome} needs ${key}` });
      }
    }
  });

// The message for an item that only designs: it has no build for a part to block and nothing for a
// part to wait on, so a designed outcome whose part links `item` is refused, with the reason sent back.
export const attendedPlanMessage = attendedDesignMessage.superRefine((value, ctx) => {
  if (value.outcome !== 'designed') {
    return;
  }

  for (const [index, part] of (value.parts ?? []).entries()) {
    if (part.blocks.includes('item') || part.blockedBy.includes('item')) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts', index],
        message:
          'a part of an item that only designs links no item: drop "item" from its blocks and blockedBy',
      });
    }
  }
});

// No flow reads this message since `attendedDesign` replaced it. It stays in each flow's `receives`
// because a live item may wait on it, and the server refuses a version that removes a message an
// item may wait on.
export const designedMessage = z.object({ location: z.string(), acceptance: lines });
