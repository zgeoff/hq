import type { FlowTools } from '@boxxy/kit';
import type { z } from 'zod';
import type { build } from '../steps/build.ts';
import type { buildBlockedReport } from './constants.ts';

type BlockedTools = FlowTools<
  { readonly buildBlocked: typeof buildBlockedReport },
  Record<string, never>
>;

// Asks the owner what a blocked build does next, with an `unblock` reply.
export function sendBuildBlocked(
  key: string,
  blocked: z.output<typeof build.outcomes.blocked>,
  tools: Pick<BlockedTools, 'reports'>,
): void {
  tools.reports.buildBlocked.send(`blocked/${key}`, {
    build: key,
    cause: blocked.cause,
    reason: blocked.reason,
    reply: 'unblock',
  });
}
