import type { FlowTools } from '@boxxy/kit';
import type { alertCleared } from '@zgeoff/boxxy-alert-feed';
import type { z } from 'zod';
import { alertFeedSender, steeringSenders } from '../policy/constants.ts';

type ClearedTools = FlowTools<
  Record<string, never>,
  { readonly alertCleared: typeof alertCleared }
>;

export type AlertClearedValue = z.output<typeof alertCleared>;

// Gives an evaluation one wait for the alert feed's word that an item's alert cleared, started on
// the first call and shared by every later one. Each read of a message moves its cursor on, so a
// blocked build that the owner answered must leave the clear for the next blocked build.
export function watchAlertCleared(
  tools: Pick<ClearedTools, 'messages'>,
): () => Promise<AlertClearedValue> {
  let cleared: Promise<AlertClearedValue> | null = null;

  return () => {
    cleared ??= readAlertCleared(tools);

    return cleared;
  };
}

// the first alertCleared message from the alert feed or a steering sender
async function readAlertCleared(tools: Pick<ClearedTools, 'messages'>): Promise<AlertClearedValue> {
  for (;;) {
    const received = await tools.messages.next('alertCleared');

    if (received.by === alertFeedSender || steeringSenders.includes(received.by)) {
      return received.value;
    }
  }
}
