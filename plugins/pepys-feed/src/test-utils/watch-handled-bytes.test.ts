import { expect, test } from 'bun:test';
import { watchHandledBytes } from './watch-handled-bytes.ts';

test('it counts a chunk as handled once the reader asks for the next one, and keeps the status and headers', async () => {
  const source = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array(3));
      controller.enqueue(new Uint8Array(2));
      controller.close();
    },
  });

  const handled: number[] = [];

  const watched = watchHandledBytes(
    new Response(source, { status: 201, headers: { 'x-kind': 'live' } }),
    (bytes) => {
      handled.push(bytes);
    },
  );

  const reader = watched.body?.getReader();

  await reader?.read();

  const afterFirst = [...handled];

  await reader?.read();

  const afterSecond = [...handled];

  const end = await reader?.read();

  expect({
    status: watched.status,
    kind: watched.headers.get('x-kind'),
    afterFirst,
    afterSecond,
    afterEnd: handled,
    isDone: end?.done,
  }).toStrictEqual({
    status: 201,
    kind: 'live',
    afterFirst: [],
    afterSecond: [3],
    afterEnd: [3, 2],
    isDone: true,
  });
});
