import { expect, test } from 'bun:test';
import { collectStrayImps } from './collect-stray-imps.ts';

test('it collects the imps of the project that no live attempt names', () => {
  const stray = collectStrayImps(
    [
      { project: 'reviews', name: 'rv-live' },
      { project: 'reviews', name: 'rv-left' },
      { project: 'shop', name: 'web' },
      { project: null, name: 'dev' },
    ],
    'reviews',
    new Set(['rv-live']),
  );

  expect(stray).toStrictEqual(['rv-left']);
});
