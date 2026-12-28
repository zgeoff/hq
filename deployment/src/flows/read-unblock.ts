import type { FlowTools } from '@boxxy/kit';
import type { z } from 'zod';
import type { unblockMessage } from './constants.ts';
import { readSteeringMessage } from './read-steering-message.ts';

type UnblockTools = FlowTools<Record<string, never>, { readonly unblock: typeof unblockMessage }>;

// Waits for the owner's answer to a blocked build.
export function readUnblock(
  key: string,
  tools: Pick<UnblockTools, 'messages'>,
): Promise<z.output<typeof unblockMessage>> {
  return readSteeringMessage(
    () => tools.messages.next('unblock'),
    (value) => value.build === key,
  );
}
