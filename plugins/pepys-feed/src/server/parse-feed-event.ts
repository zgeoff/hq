import { z } from 'zod';
import type { ServerEvent } from './create-event-parser.ts';
import { parseMessageList } from './parse-message-list.ts';

export type FeedEvent =
  | { readonly kind: 'messages'; readonly messages: readonly unknown[] }
  | { readonly kind: 'closed' }
  | { readonly kind: 'offset'; readonly offset: string }
  | { readonly kind: 'ignored' };

const controlData = z.object({
  streamClosed: z.boolean().optional(),
  streamNextOffset: z.string().optional(),
});

// What one server-sent event of a live read says: new messages, the end of the stream, the
// offset the reader has reached, or nothing the reader acts on.
export function parseFeedEvent(event: ServerEvent): FeedEvent {
  if (event.event === 'data') {
    const messages = parseMessageList(event.data);

    return messages === null ? { kind: 'ignored' } : { kind: 'messages', messages };
  }

  if (event.event === 'control') {
    try {
      const control = controlData.safeParse(JSON.parse(event.data));

      if (control.success && control.data.streamClosed === true) {
        return { kind: 'closed' };
      }

      const offset = control.data?.streamNextOffset;

      return offset === undefined ? { kind: 'ignored' } : { kind: 'offset', offset };
    } catch {
      return { kind: 'ignored' };
    }
  }

  return { kind: 'ignored' };
}
