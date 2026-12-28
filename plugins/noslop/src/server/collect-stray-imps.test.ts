import { expect, test } from 'bun:test';
import { collectStrayImps } from './collect-stray-imps.ts';

test('it collects the imps of the project that no live attempt names', () => {
  const stray = collectStrayImps(
    [
      { id: 'imp-1', project: 'reviews', name: 'rv-live' },
      { id: 'imp-2', project: 'reviews', name: 'rv-left' },
      { id: 'imp-3', project: 'shop', name: 'web' },
      { id: 'imp-4', project: null, name: 'dev' },
    ],
    'reviews',
    new Set(['rv-live']),
  );

  expect(stray).toStrictEqual([{ id: 'imp-2', project: 'reviews', name: 'rv-left' }]);
});
