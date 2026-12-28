import { expect, test } from 'bun:test';
import { collectClearedItems } from './collect-cleared-items.ts';

test('it collects each live alert item whose key no firing alert has', () => {
  expect(
    collectClearedItems(
      [
        'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
        'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:05:00.000Z',
      ],
      new Set(['alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T04:05:00.000Z']),
    ),
  ).toStrictEqual([
    {
      item: 'alert/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
      alertname: 'CronJobStale',
      fingerprint: '6f2c0a1b2c3d4e5f',
      startsAt: '2026-12-20T03:50:00.000Z',
    },
  ]);
});

test('it collects the item of an alert whose name holds a slash, under its decoded name', () => {
  expect(
    collectClearedItems(['alert/Backup%2FRestic/6f2c/2026-12-20T04:10:00.000Z'], new Set()),
  ).toStrictEqual([
    {
      item: 'alert/Backup%2FRestic/6f2c/2026-12-20T04:10:00.000Z',
      alertname: 'Backup/Restic',
      fingerprint: '6f2c',
      startsAt: '2026-12-20T04:10:00.000Z',
    },
  ]);
});

test('it collects nothing for a live key that names no alert episode', () => {
  expect(
    collectClearedItems(['red-main/wren/kite/push/2026-12-19T08:30:00.000Z/1/1'], new Set()),
  ).toStrictEqual([]);
});
