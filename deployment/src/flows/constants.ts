import type { ReporterBinding } from '@boxxy/kit';
import { jsonlFile } from '@boxxy/reporter-jsonl';
import { alertCleared } from '@zgeoff/boxxy-alert-feed';
import { z } from 'zod';
import { build } from '../steps/build.ts';
import { design } from '../steps/design.ts';
import { pullRequest } from '../steps/pull-request.ts';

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

const designedBranch = design.outcomes.designed.extend({ outcome: z.literal('designed') });
const droppedBranch = z.object({ outcome: z.literal('dropped'), reason: z.string() });

// What an attended design session sends back: the design step's own result, so a builder can't tell
// who made the design, or the owner's reason for dropping it.
export const attendedDesignMessage = z.discriminatedUnion('outcome', [
  designedBranch,
  droppedBranch,
]);

// The message for an item that only designs: it has no build for a part to block and nothing for a
// part to wait on, so a designed outcome whose part links `item` is refused, with the reason sent back.
export const attendedPlanMessage = z.discriminatedUnion('outcome', [
  designedBranch.superRefine((value, ctx) => {
    for (const [index, part] of value.parts.entries()) {
      if (part.blocks.includes('item') || part.blockedBy.includes('item')) {
        ctx.addIssue({
          code: 'custom',
          path: ['parts', index],
          message:
            'a part of an item that only designs links no item: drop "item" from its blocks and blockedBy',
        });
      }
    }
  }),
  droppedBranch,
]);

// No flow reads this message since `attendedDesign` replaced it. It stays in each flow's `receives`
// because a live item may wait on it, and the server refuses a version that removes a message an
// item may wait on.
export const designedMessage = z.object({ location: z.string(), acceptance: lines });

// asks the owner what a build that ended `blocked` does next
export const buildBlockedReport = z.object({
  // the build's key, such as `build/2`
  build: z.string(),
  cause: build.outcomes.blocked.shape.cause,
  reason: z.string(),
  reply: z.literal('unblock'),
});

// the answer to `buildBlockedReport`
export const unblockMessage = z.object({
  // the blocked build that this answers
  build: z.string(),
  decision: z.enum(['continue', 'stop']),

  // what the builder does next; empty unless the decision is `continue`
  findings: z.array(z.string()).default([]),
});

// what a build flow sends the owner
export const buildReports = {
  designWanted: designWantedReport,
  goAheadNeeded: z.object({
    pullRequest,
    head: z.string(),
    paths: lines,
    reply: z.literal('goAhead'),
  }),
  rulingNeeded: z.object({
    pullRequest,
    head: z.string(),
    cause: z.enum(['review', 'repair', 'stale', 'owner']),

    // the findings still open
    findings: lines,
    reply: z.literal('ruling'),
  }),
  buildBlocked: buildBlockedReport,
  landed: z.object({ pullRequest, commit: z.string() }),
};

// the owner's answer about a head
export const goAheadMessage = z.object({
  pullRequest,
  head: z.string(),
  decision: z.enum(['merge', 'changes', 'stop']),

  // what the owner wants changed; empty unless the decision is `changes`
  findings: lines,
});

export const buildReceives = {
  attendedDesign: attendedDesignMessage,
  designed: designedMessage,
  goAhead: goAheadMessage,

  // the owner's answer once the rounds run out, with the same parts as a go-ahead
  ruling: goAheadMessage,
  unblock: unblockMessage,

  // the alert feed's word that the alert of an item that the alert-firing source filed has cleared
  alertCleared,
};
