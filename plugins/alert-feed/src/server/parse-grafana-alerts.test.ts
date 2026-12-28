import { expect, test } from 'bun:test';
import { parseGrafanaAlerts } from './parse-grafana-alerts.ts';

test("it turns an alert of Grafana 13.2.3's alert list into the alert's payload", () => {
  // an answer of a local Grafana 13.2.3, with the rule's annotations filled in
  const answer = [
    {
      annotations: {
        __alert_rule_namespace_uid__: 'eg8n9yj22urcwe',
        __orgId__: '1',
        summary: 'backup/restic is 2h late',
        impact: 'Backups have stopped landing.',
        firstStep: "Read the logs of the CronJob's last failed job.",
        dashboard: 'Cluster / CronJobs / Last success',
        logQuery: '{namespace="backup", job=~"restic-.*"}',
        clears: 'A run of the CronJob succeeds.',
        ownerIf: '',
        target: "each CronJob succeeds within 1.5 times its schedule's interval",
      },
      endsAt: '2026-12-28T14:48:50.000Z',
      fingerprint: 'cf79549eb070df35',
      receivers: [{ name: 'empty' }],
      startsAt: '2026-12-28T14:45:20.000Z',
      status: { inhibitedBy: [], silencedBy: [], state: 'active' },
      updatedAt: '2026-12-28T14:46:50.005Z',
      generatorURL: 'http://localhost:3000/alerting/grafana/always-agent/view',
      labels: {
        __alert_rule_uid__: 'always-agent',
        acts: 'agent',
        alertname: 'CronJobStale',
        grafana_folder: 'cluster',
        repo: 'zgeoff/cloud',
        service: 'nixie',
      },
    },
  ];

  expect(parseGrafanaAlerts(answer)).toStrictEqual({
    kind: 'parsed',
    held: [],
    alerts: [
      {
        alertname: 'CronJobStale',
        fingerprint: 'cf79549eb070df35',
        startsAt: '2026-12-28T14:45:20.000Z',
        repo: 'zgeoff/cloud',
        summary: 'backup/restic is 2h late',
        impact: 'Backups have stopped landing.',
        firstStep: "Read the logs of the CronJob's last failed job.",
        dashboard: 'Cluster / CronJobs / Last success',
        logQuery: '{namespace="backup", job=~"restic-.*"}',
        clears: 'A run of the CronJob succeeds.',
        service: 'nixie',
        target: "each CronJob succeeds within 1.5 times its schedule's interval",
        labels: {
          __alert_rule_uid__: 'always-agent',
          acts: 'agent',
          alertname: 'CronJobStale',
          grafana_folder: 'cluster',
          repo: 'zgeoff/cloud',
          service: 'nixie',
        },
        generatorURL: 'http://localhost:3000/alerting/grafana/always-agent/view',
      },
    ],
    skipped: [],
  });
});

test('it skips an alert that lacks a field its item needs, under the key its item would have', () => {
  const answer = [
    {
      annotations: { summary: '/var is 91% full', impact: 'Writes fail.' },
      fingerprint: '0f1e2d3c4b5a6978',
      startsAt: '2026-12-20T04:00:00.000Z',
      generatorURL: 'https://grafana.example.test/alerting/grafana/diskfilling/view',
      labels: { alertname: 'DiskFilling', acts: 'agent' },
    },
  ];

  expect(parseGrafanaAlerts(answer)).toStrictEqual({
    kind: 'parsed',
    held: [],
    alerts: [],
    skipped: [
      {
        key: 'alert/DiskFilling/0f1e2d3c4b5a6978/2026-12-20T04:00:00.000Z',
        reason:
          'it has no label repo, annotation firstStep, annotation dashboard, annotation clears, annotation target',
      },
    ],
  });
});

test('it skips an alert with no alert name under no key', () => {
  expect(
    parseGrafanaAlerts([
      {
        labels: {},
        annotations: {},
        fingerprint: 'f',
        startsAt: '2026-12-20T04:10:00Z',
        generatorURL: '',
      },
    ]),
  ).toStrictEqual({
    kind: 'parsed',
    held: [],
    alerts: [],
    skipped: [
      { key: null, reason: expect.stringMatching(/^it has no label alertname, label repo, /u) },
    ],
  });
});

test('it skips an alert with no annotations under its key', () => {
  expect(
    parseGrafanaAlerts([
      {
        labels: { alertname: 'Backup/Restic', repo: 'zgeoff/cloud' },
        annotations: null,
        fingerprint: '6f2c',
        startsAt: '2026-12-20T04:10:00Z',
        generatorURL: '',
      },
    ]),
  ).toStrictEqual({
    kind: 'parsed',
    held: [],
    alerts: [],
    skipped: [
      {
        key: 'alert/Backup%2FRestic/6f2c/2026-12-20T04:10:00Z',
        reason: expect.stringMatching(/^it has no annotation summary, /u),
      },
    ],
  });
});

test('it skips an alert whose start is no time under no key', () => {
  expect(
    parseGrafanaAlerts([
      {
        labels: { alertname: 'CronJobStale', repo: 'zgeoff/cloud' },
        annotations: {},
        fingerprint: '6f2c',
        startsAt: 'soon',
        generatorURL: '',
      },
    ]),
  ).toStrictEqual({
    kind: 'parsed',
    held: [],
    alerts: [],
    skipped: [{ key: null, reason: 'it has no labels, fingerprint or valid start' }],
  });
});

test('it calls an answer that is not a list malformed', () => {
  expect(parseGrafanaAlerts({ message: 'Invalid API key' })).toStrictEqual({ kind: 'malformed' });
});

test('it keeps a silenced alert under its key, files none of it, and skips none of it', () => {
  // an answer of a local Grafana 13.2.3 for an alert under a silence
  const answer = [
    {
      annotations: { summary: 'backup/restic is 2h late' },
      fingerprint: '426fd96492376a0c',
      startsAt: '2026-12-28T15:47:30.000Z',
      status: { inhibitedBy: [], silencedBy: ['ed19aa58'], state: 'suppressed' },
      generatorURL: 'http://localhost:3000/alerting/grafana/ag8nfie40jxfke/view',
      labels: { acts: 'agent', alertname: 'CronJobStale', repo: 'zgeoff/cloud' },
    },
  ];

  expect(parseGrafanaAlerts(answer)).toStrictEqual({
    kind: 'parsed',
    alerts: [],
    skipped: [],
    held: ['alert/CronJobStale/426fd96492376a0c/2026-12-28T15:47:30.000Z'],
  });
});

test.each(['cloud', 'zgeoff/cloud/main', '../cloud', 'zgeoff/..'])(
  'it skips an alert whose repo label %s is no owner/name pair, and names its rule',
  (repo) => {
    expect(
      parseGrafanaAlerts([
        {
          labels: { alertname: 'CronJobStale', repo },
          annotations: {
            summary: 'backup/restic is 2h late',
            impact: 'Backups have stopped landing.',
            firstStep: "Read the logs of the CronJob's last failed job.",
            dashboard: 'Cluster / CronJobs / Last success',
            clears: 'A run of the CronJob succeeds.',
            target: 'each CronJob succeeds on time',
          },
          fingerprint: '6f2c',
          startsAt: '2026-12-20T04:10:00Z',
          generatorURL: '',
        },
      ]),
    ).toStrictEqual({
      kind: 'parsed',
      held: [],
      alerts: [],
      skipped: [
        {
          key: 'alert/CronJobStale/6f2c/2026-12-20T04:10:00Z',
          reason: `the rule CronJobStale needs a repo label of the form owner/name, and has ${JSON.stringify(repo)}`,
        },
      ],
    });
  },
);
