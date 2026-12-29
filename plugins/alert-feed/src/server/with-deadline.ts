import type { Clock } from '@zgeoff/std';

// Runs a call with a signal that aborts when the caller's signal does, or once the delay passes on
// the clock. The timer stops when the call settles.
export async function withDeadline<Value>(
  clock: Clock,
  delayMs: number,
  signal: AbortSignal | undefined,
  call: (signal: AbortSignal) => Promise<Value>,
): Promise<Value> {
  const deadline = new AbortController();

  const cancel = clock.schedule(() => {
    deadline.abort(new Error(`no answer within ${delayMs / 1000}s`));
  }, delayMs);

  const callSignal =
    signal === undefined ? deadline.signal : AbortSignal.any([signal, deadline.signal]);

  try {
    return await call(callSignal);
  } finally {
    cancel();
  }
}
