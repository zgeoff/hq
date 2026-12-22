import { test } from 'bun:test';
import { ignoreRejection } from './ignore-rejection.ts';

test('it leaves no unhandled rejection for a promise that rejects', async () => {
  ignoreRejection(Promise.reject(new Error('kettle is cold')), 'the test only needs it handled');

  // the runner fails the test on a rejection still unhandled at the next turn of the event loop
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
});
