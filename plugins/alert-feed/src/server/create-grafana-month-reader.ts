import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import type { AlertFeedConfig, GrafanaMonthReader, ReviewMonth } from './types.ts';
import { withDeadline } from './with-deadline.ts';

// the most state changes one read of Grafana's state history takes
const historyLimit = 10_000;

const stateChange = z.object({
  alertName: z.string(),
  newState: z.string(),
  prevState: z.string(),
  time: z.number(),
});

const stateHistory = z.array(stateChange);

const listedRule = z.object({
  name: z.string(),
  labels: z.record(z.string(), z.string()).default({}),
});

// a rule group, whose `file` is its folder
const ruleGroup = z.object({ file: z.string(), rules: z.array(listedRule) });
const ruleList = z.object({ data: z.object({ groups: z.array(ruleGroup) }) });

const matcher = z.object({
  name: z.string(),
  value: z.string(),
  isRegex: z.boolean(),
  isEqual: z.boolean().default(true),
});

const silence = z.object({
  matchers: z.array(matcher),
  comment: z.string(),
  createdBy: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
});

const silenceList = z.array(silence);
const sample = z.object({ value: z.tuple([z.number(), z.string()]) });
const promVector = z.object({ data: z.object({ result: z.array(sample) }) });
const rulesPath = '/api/prometheus/grafana/api/v1/rules';
const silencesPath = '/api/alertmanager/grafana/api/v2/silences';

// Grafana's HTTP API for the monthly review's reads, with the Viewer token.
export function createGrafanaMonthReader(config: AlertFeedConfig): GrafanaMonthReader {
  return {
    readStateHistory: async (month, signal) => {
      const path = `/api/annotations?type=alert&from=${month.fromMs}&to=${month.toMs - 1}&limit=${historyLimit}`;

      const changes = await readGrafana(config, signal, path, stateHistory);

      return { changes, cut: changes.length >= historyLimit };
    },
    readRuleGroups: async (signal) => {
      const list = await readGrafana(config, signal, rulesPath, ruleList);

      return list.data.groups.map((group) => ({ folder: group.file, rules: group.rules }));
    },
    readSilences: (signal) => readGrafana(config, signal, silencesPath, silenceList),
    readBackupPosts: async (month, signal) => {
      const vector = await readGrafana(
        config,
        signal,
        buildBackupPostsPath(config, month),
        promVector,
      );

      const [firstSample] = vector.data.result;

      return firstSample === undefined ? null : Math.round(Number(firstSample.value[1]));
    },
  };
}

const readTimeoutMs = 30_000;

// One read of Grafana, parsed. Every failure rejects with the endpoint it failed at, a timeout and
// an answer that isn't JSON too.
async function readGrafana<Schema extends z.ZodType>(
  config: AlertFeedConfig,
  signal: AbortSignal,
  path: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const [where] = path.split('?');

  const read = await toSettledResult(
    withDeadline(config.clock, readTimeoutMs, signal, async (readSignal) => {
      const response = await config.fetch(`${config.grafana.url}${path}`, {
        headers: { authorization: `Bearer ${config.grafana.token}`, accept: 'application/json' },
        signal: readSignal,
      });

      if (!response.ok) {
        throw new Error(`Grafana answered ${response.status}`);
      }

      const body: unknown = await response.json();

      const parsed = schema.safeParse(body);

      if (!parsed.success) {
        throw new Error("Grafana's answer is not the shape the review reads");
      }

      return parsed.data;
    }),
  );

  if (read.status === 'rejected') {
    const reason = read.reason instanceof Error ? read.reason.message : String(read.reason);

    throw new Error(`${where}: ${reason}`);
  }

  return read.value;
}

// the UID kube-prometheus-stack gives the Prometheus datasource it provisions in Grafana
const defaultPrometheusUID = 'prometheus';

// the posts sent to the backup channel in the month, less the ones that failed, at the month's end
function buildBackupPostsPath(config: AlertFeedConfig, month: ReviewMonth): string {
  const rangeSeconds = Math.round((month.toMs - month.fromMs) / 1000);
  const sent = `sum(increase(grafana_alerting_notifications_total{integration="discord"}[${rangeSeconds}s]))`;
  const failed = `(sum(increase(grafana_alerting_notifications_failed_total{integration="discord"}[${rangeSeconds}s])) or vector(0))`;

  const params = new URLSearchParams({
    query: `${sent} - ${failed}`,
    time: String(month.toMs / 1000),
  });

  const uid = encodeURIComponent(config.grafana.prometheusUID ?? defaultPrometheusUID);

  return `/api/datasources/proxy/uid/${uid}/api/v1/query?${params.toString()}`;
}
