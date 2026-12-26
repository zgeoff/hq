// Passes an answer through, and calls `onHandled` with the size of each chunk once its reader asks
// for the next one. A reader that handles each chunk before it reads again, as the feed does, has
// then handled it.
export function watchHandledBytes(
  response: Response,
  onHandled: (bytes: number) => void,
): Response {
  if (response.body === null) {
    return response;
  }

  const reader = response.body.getReader();
  let lastSize = 0;

  const body = new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        if (lastSize > 0) {
          onHandled(lastSize);
        }

        lastSize = 0;

        const chunk: { done: boolean; value?: Uint8Array } = await reader.read();

        if (chunk.done || chunk.value === undefined) {
          controller.close();

          return;
        }

        lastSize = chunk.value.length;

        controller.enqueue(chunk.value);
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );

  return new Response(body, {
    status: response.status,
    headers: Object.fromEntries(response.headers),
  });
}
