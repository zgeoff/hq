import { z } from 'zod';

const messageList = z.array(z.unknown());

// The messages in the body of a page, or null when the body isn't a JSON list. A failed parse
// returns no text of the body, because the body holds rows.
export function parseMessageList(text: string): readonly unknown[] | null {
  try {
    const parsed = messageList.safeParse(JSON.parse(text));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
