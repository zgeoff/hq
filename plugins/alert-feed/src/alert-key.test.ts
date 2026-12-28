import { expect, test } from 'bun:test';
import { alertKey } from './alert-key.ts';

test.each([
  {
    alertname: 'CronJobStale',
    fingerprint: '6f2c0a1b2c3d4e5f',
    startsAt: '2026-12-20T04:10:00.000Z',
  },
  { alertname: 'Backup/Restic', fingerprint: '6f2c', startsAt: '2026-12-20T04:10:00.000Z' },
  { alertname: 'Disk 90%', fingerprint: '0f1e', startsAt: '2026-12-20T04:10:00.000Z' },
])('it parses the key it builds for $alertname back to the same episode', (episode) => {
  expect(alertKey.parse(alertKey.build(episode))).toStrictEqual(episode);
});

test('it builds a key that starts with the prefixes of its alert name and instance', () => {
  const episode = {
    alertname: 'Backup/Restic',
    fingerprint: '6f2c',
    startsAt: '2026-12-20T04:10:00.000Z',
  };

  expect({
    key: alertKey.build(episode),
    namePrefix: alertKey.namePrefix(episode.alertname),
    instancePrefix: alertKey.instancePrefix(episode),
  }).toStrictEqual({
    key: 'alert/Backup%2FRestic/6f2c/2026-12-20T04:10:00.000Z',
    namePrefix: 'alert/Backup%2FRestic/',
    instancePrefix: 'alert/Backup%2FRestic/6f2c/',
  });
});

test.each([
  'red-main/wren/kite/push/2026-12-19T08:30:00.000Z/1/1',
  'alert/CronJobStale/6f2c0a1b2c3d4e5f',
  'alert/CronJobStale//2026-12-20T03:50:00.000Z',
  'alerts/CronJobStale/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
  'item-412',
  'alert/manual/copied/anything',
  'alert/Bad%E0/6f2c0a1b2c3d4e5f/2026-12-20T03:50:00.000Z',
])('it parses no episode from the key %s', (key) => {
  expect(alertKey.parse(key)).toBeNull();
});
