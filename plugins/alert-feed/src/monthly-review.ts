import { z } from 'zod';

// a rule that fired in the month, with how many times it began firing, which is 0 for one that
// fired from an earlier month; `folder` and `acts` are null
// for a rule Grafana no longer holds
const firedRule = z.object({
  alertname: z.string(),
  folder: z.string().nullable(),
  acts: z.string().nullable(),
  episodes: z.number(),
});

// the bugs the alert source filed for one alert name's episodes that began in the month
const ruleItems = z.object({ alertname: z.string(), filed: z.number(), open: z.number() });

// a Grafana silence that overlapped the month, expired or not
const monthSilence = z.object({
  // the silence's matchers, as Alertmanager writes them, such as `alertname="CronJobStale"`
  matchers: z.string(),

  // the silence's comment, which holds its reason and link
  reason: z.string(),
  createdBy: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),

  // true when Grafana still holds an earlier silence with the same matchers
  renewed: z.boolean(),
});

// a start of firing of an `acts="owner"` rule or an `alert-path` rule, each of which reaches Stu
const stuEpisode = z.object({
  alertname: z.string(),
  reach: z.enum(['owner', 'alert-path']),
  startsAt: z.string(),
});

const firedRules = z.array(firedRule);
const itemsByRule = z.array(ruleItems);
const monthSilences = z.array(monthSilence);
const stuEpisodes = z.array(stuEpisode);

export const monthlyReview = {
  kind: 'event',
  name: 'monthly-review',

  // the counts of one calendar month in UTC, each from the one place the design names
  payload: z.object({
    // the month the counts cover, as YYYY-MM, and ISO times of its start and the next month's
    month: z.string(),
    from: z.string(),
    to: z.string(),

    // from Grafana's state history
    rules: firedRules,

    // true when the state history held as many changes as one read takes, so `rules` and
    // `episodes` may count only the newest of them
    historyCut: z.boolean(),

    // from boxxy's bugs, by the alert key each bug is filed under, with a 0 for each `agent` rule
    // that fired and filed none
    items: itemsByRule,

    // from Grafana's silence API
    silences: monthSilences,

    // from Grafana's state history
    episodes: stuEpisodes,

    // from Grafana's sent-notification counter for the Discord integration, through Prometheus;
    // null when Prometheus holds no such counter
    backupPosts: z.number().nullable(),
  }),
} as const;
