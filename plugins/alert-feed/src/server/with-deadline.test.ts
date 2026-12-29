import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { withDeadline } from './with-deadline.ts';

test('it aborts the call once its delay passes on the clock', async () => {
  const clock = createFakeClock();

  const call = withDeadline(
    clock,
    30_000,
    undefined,
    (signal) =>
      new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const reason: unknown = signal.reason;
          const error = reason instanceof Error ? reason : new Error('aborted');

          reject(error);
        });
      }),
  );

  clock.advance(30_000);

  await expect(call).rejects.toThrow('no answer within 30s');
});

test('it stops its timer once the call settles', async () => {
  const clock = createFakeClock();

  const answer = await withDeadline(clock, 30_000, undefined, () => Promise.resolve('done'));

  expect({ answer, pending: clock.countPending() }).toStrictEqual({ answer: 'done', pending: 0 });
});
