import { expect, test } from 'bun:test';
import { fireBuiltSource } from './fire-built-source.ts';

test("it answers with the loader's fault for a source the built deployment lacks", async () => {
  const fired = await fireBuiltSource({
    source: 'no-such-source',
    at: '2026-12-20T04:12:00.000Z',
    live: [],
    payload: {},
  });

  expect(fired).toStrictEqual({
    kind: 'fired',
    result: {
      ok: false,
      failure: { kind: 'threw', message: 'the version has no source no-such-source' },
    },
  });
});
