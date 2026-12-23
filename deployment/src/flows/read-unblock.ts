import type { FlowTools } from '@boxxy/kit';
import type { z } from 'zod';
import type { build } from '../steps/build.ts';
import type { buildBlockedReport, unblockMessage } from './constants.ts';
import { readSteeringMessage } from './read-steering-message.ts';

type UnblockTools = FlowTools<
  { readonly buildBlocked: typeof buildBlockedReport },
  { readonly unblock: typeof unblockMessage }
>;

// Asks the owner what a blocked build does next, and waits for his answer to that build.
export function readUnblock(
  key: string,
  blocked: z.output<typeof build.outcomes.blocked>,
  tools: Pick<UnblockTools, 'reports' | 'messages'>,
): Promise<z.output<typeof unblockMessage>> {
  tools.reports.buildBlocked.send(`blocked/${key}`, {
    build: key,
    cause: blocked.cause,
    reason: blocked.reason,
    reply: 'unblock',
  });

  return readSteeringMessage(
    () => tools.messages.next('unblock'),
    (value) => value.build === key,
  );
}
