import type { FlowTools } from '@boxxy/kit';
import type { alertCleared } from '@zgeoff/boxxy-alert-feed';
import type { z } from 'zod';
import { steeringSenders } from '../policy/constants.ts';
import type { build } from '../steps/build.ts';
import type { buildBlockedReport, unblockMessage } from './constants.ts';

type UnblockTools = FlowTools<
  { readonly buildBlocked: typeof buildBlockedReport },
  { readonly unblock: typeof unblockMessage; readonly alertCleared: typeof alertCleared }
>;

export type UnblockOrCleared =
  | { readonly kind: 'answered'; readonly answer: z.output<typeof unblockMessage> }
  | { readonly kind: 'cleared'; readonly cleared: z.output<typeof alertCleared> };

// Asks the owner what a blocked build of an alert's item does next, and waits for his answer to that
// build or for the alert's clear. When the history holds both, his answer wins, so a later message
// never undoes what an earlier evaluation went ahead with.
export async function readUnblockOrCleared(
  key: string,
  blocked: z.output<typeof build.outcomes.blocked>,
  cleared: Promise<z.output<typeof alertCleared>>,
  tools: Pick<UnblockTools, 'reports' | 'messages'>,
): Promise<UnblockOrCleared> {
  tools.reports.buildBlocked.send(`blocked/${key}`, {
    build: key,
    cause: blocked.cause,
    reason: blocked.reason,
    reply: 'unblock',
  });

  for (;;) {
    // a race of two messages the history already holds settles with the first one listed
    const received = await Promise.race([
      tools.messages.next('unblock').then((message) => ({ kind: 'answer' as const, message })),
      cleared.then((value) => ({ kind: 'cleared' as const, cleared: value })),
    ]);

    if (received.kind === 'cleared') {
      return received;
    }

    if (steeringSenders.includes(received.message.by) && received.message.value.build === key) {
      return { kind: 'answered', answer: received.message.value };
    }
  }
}
