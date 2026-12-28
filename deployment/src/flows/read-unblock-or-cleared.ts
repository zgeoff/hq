import type { FlowTools } from '@boxxy/kit';
import type { alertCleared } from '@zgeoff/boxxy-alert-feed';
import type { z } from 'zod';
import { alertFeedSender, steeringSenders } from '../policy/constants.ts';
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
// build or for the alert feed's word that the alert cleared. When the history holds both, his answer
// wins, so a later message never undoes what an earlier evaluation went ahead with.
export async function readUnblockOrCleared(
  key: string,
  blocked: z.output<typeof build.outcomes.blocked>,
  tools: Pick<UnblockTools, 'reports' | 'messages'>,
): Promise<UnblockOrCleared> {
  tools.reports.buildBlocked.send(`blocked/${key}`, {
    build: key,
    cause: blocked.cause,
    reason: blocked.reason,
    reply: 'unblock',
  });

  let nextAnswer = tools.messages.next('unblock');
  let nextCleared = tools.messages.next('alertCleared');

  for (;;) {
    // a race of two messages the history already holds settles with the first one listed
    const received = await Promise.race([
      nextAnswer.then((message) => ({ name: 'unblock' as const, message })),
      nextCleared.then((message) => ({ name: 'alertCleared' as const, message })),
    ]);

    if (received.name === 'unblock') {
      if (steeringSenders.includes(received.message.by) && received.message.value.build === key) {
        return { kind: 'answered', answer: received.message.value };
      }

      nextAnswer = tools.messages.next('unblock');
      continue;
    }

    if (received.message.by === alertFeedSender || steeringSenders.includes(received.message.by)) {
      return { kind: 'cleared', cleared: received.message.value };
    }

    nextCleared = tools.messages.next('alertCleared');
  }
}
