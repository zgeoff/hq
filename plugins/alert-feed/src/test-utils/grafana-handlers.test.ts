import { expect, test } from 'bun:test';
import { z } from 'zod';
import {
  failGrafanaRead,
  grafanaURL,
  hookGrafanaRead,
  seedGrafanaAlert,
  seedGrafanaToken,
} from './grafana-handlers.ts';

function setupTest() {
  seedGrafanaToken('viewer');

  const labels = z.object({ alertname: z.string() });
  const listedAlerts = z.array(z.object({ labels }));

  // reads the list with the query and the token, and gives each listed alert's name
  return {
    readNames: async (query: string, token: string) => {
      const response = await fetch(`${grafanaURL}/api/alertmanager/grafana/api/v2/alerts${query}`, {
        headers: { authorization: `Bearer ${token}` },
      });

      const body: unknown = await response.json();

      const listed = listedAlerts.safeParse(body);

      return {
        status: response.status,
        names: listed.success ? listed.data.map((alert) => alert.labels.alertname) : body,
      };
    },
  };
}

test.each([
  {
    query: '?active=true&silenced=false&inhibited=false&filter=acts%3D%22agent%22',
    names: ['AgentFiring'],
  },
  {
    query: '?filter=acts%3D%22agent%22',
    names: ['AgentFiring', 'AgentSilenced', 'AgentInhibited'],
  },
  { query: '?active=true&silenced=false&inhibited=false', names: ['AgentFiring', 'OwnerFiring'] },
])('it lists the alerts that $query selects, as Grafana does', async (row) => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'AgentFiring', acts: 'agent' },
    fingerprint: 'AgentFiring',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  await seedGrafanaAlert({
    labels: { alertname: 'AgentSilenced', acts: 'agent' },
    fingerprint: 'AgentSilenced',
    startsAt: '2026-12-20T04:00:00.000Z',
    silenced: true,
  });

  await seedGrafanaAlert({
    labels: { alertname: 'AgentInhibited', acts: 'agent' },
    fingerprint: 'AgentInhibited',
    startsAt: '2026-12-20T04:00:00.000Z',
    inhibited: true,
  });

  await seedGrafanaAlert({
    labels: { alertname: 'OwnerFiring', acts: 'owner' },
    fingerprint: 'OwnerFiring',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  const read = await ctx.readNames(row.query, 'viewer');

  expect(read).toStrictEqual({ status: 200, names: row.names });
});

test('it answers 401 to a token no test seeded', async () => {
  const ctx = setupTest();

  const read = await ctx.readNames('', 'unknown');

  expect(read).toStrictEqual({
    status: 401,
    names: { message: 'Invalid API key' },
  });
});

test('it answers a failed read with the status a test set, once', async () => {
  const ctx = setupTest();

  await seedGrafanaAlert({
    labels: { alertname: 'OwnerFiring', acts: 'owner' },
    fingerprint: 'OwnerFiring',
    startsAt: '2026-12-20T04:00:00.000Z',
  });

  failGrafanaRead(503);

  const failed = await ctx.readNames('?filter=acts%3D%22owner%22', 'viewer');
  const next = await ctx.readNames('?filter=acts%3D%22owner%22', 'viewer');

  expect([failed, next]).toStrictEqual([
    { status: 503, names: { message: 'failed' } },
    { status: 200, names: ['OwnerFiring'] },
  ]);
});

test('it lists the alerts as they were when the read began, whatever a read hook seeds', async () => {
  const ctx = setupTest();

  hookGrafanaRead(() =>
    seedGrafanaAlert({
      labels: { alertname: 'LateFiring', acts: 'agent' },
      fingerprint: 'LateFiring',
      startsAt: '2026-12-20T04:00:00.000Z',
    }),
  );

  const first = await ctx.readNames('', 'viewer');
  const second = await ctx.readNames('', 'viewer');

  expect([first.names, second.names]).toStrictEqual([[], ['LateFiring']]);
});
