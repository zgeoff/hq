import { z } from 'zod';
import type { ServerEvent } from './create-event-parser.ts';
import { parseMessageList } from './parse-message-list.ts';

export type FeedEvent =
  | { readonly kind: 'messages'; readonly messages: readonly unknown[] }
  | { readonly kind: 'closed' }
  | { readonly kind: 'ignored' };

const controlData = z.object({ streamClosed: z.boolean().optional() });

// What one server-sent event of a live read says: new messages, the end of the stream, or nothing
// the reader acts on.
export function parseFeedEvent(event: ServerEvent): FeedEvent {
  if (event.event === 'data') {
    const messages = parseMessageList(event.data);

    return messages === null ? { kind: 'ignored' } : { kind: 'messages', messages };
  }

  if (event.event === 'control') {
    try {
      const control = controlData.safeParse(JSON.parse(event.data));

      return control.success && control.data.streamClosed === true
        ? { kind: 'closed' }
        : { kind: 'ignored' };
    } catch {
      return { kind: 'ignored' };
    }
  }

  return { kind: 'ignored' };
}
