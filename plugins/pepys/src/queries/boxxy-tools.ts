import type { EntityID } from '@pepys/kit';
import { ToolInputError, defineTool, entityIDSchema } from '@pepys/kit';
import { sql } from 'kysely';
import { z } from 'zod';
import { boxxyAttemptConsumer } from '../boxxy-attempt-consumer.ts';
import { costSchema } from './cost-schema.ts';

const entityInput = z.object({
  entity: entityIDSchema.describe(
    'Boxxy item ID such as boxxy:item:reef-8 or a touched entity such as github:pull_request:803.',
  ),
});

const totals = z.object({
  attempts: z.number(),
  attemptsWithoutCost: z.number(),
  chargedUSD: z.number(),
  listPriceUSD: z.number(),
});

const reads = [boxxyAttemptConsumer] as const;
const narrow = 'Choose a shorter reporting period.';
const modelUsage = costSchema.shape.totals.shape.models.element;
const modelKey = z.tuple([z.string(), z.string()]);

const totalColumns = sql`count(*) as attempts,
 coalesce(sum(case when usage='unavailable' or (cost_usd is null and json_array_length(models)>0) then 1 else 0 end),0) as "attemptsWithoutCost",
 cast(printf('%.15g',coalesce(sum(case when cost_basis='charged' then cost_usd else 0 end),0)) as real) as "chargedUSD",
 cast(printf('%.15g',coalesce(sum(case when cost_basis='list-price' then cost_usd else 0 end),0)) as real) as "listPriceUSD"`;

const totalsSchema = totals.extend({ groups: z.number() });

const cost = defineTool({
  name: 'pepys_boxxy_cost',
  description:
    'Summarises what ended attempts spent on an item or a touched entity, with token counts by model. Use it to check a work cost. Charged and list prices are separate and missing costs make the total a lower bound. Each page lists up to 20 models.',
  guidance: { pepys_boxxy_timeline: 'Use pepys_boxxy_timeline for the individual attempts.' },
  input: entityInput,
  reads,
  narrow:
    'A model exceeds the result limit. Request an attempt breakdown from the deployment owner.',
  output: totals,
  page: { item: modelUsage, key: modelKey },
  handler: async (call) => {
    const where = selectEntity(call.input.entity);
    const after = call.after;

    const grouped = sql`with selected as (select models from boxxy_attempt where ${where}),
 grouped as (select json_extract(value,'$.provider') as provider,json_extract(value,'$.model') as model,
 sum(json_extract(value,'$.inputTokens')) as "inputTokens",sum(json_extract(value,'$.outputTokens')) as "outputTokens",
 sum(json_extract(value,'$.cacheReadInputTokens')) as "cacheReadInputTokens",sum(json_extract(value,'$.cacheWriteInputTokens')) as "cacheWriteInputTokens"
 from selected,json_each(selected.models) group by provider,model)`;

    const summary =
      await sql`${grouped} select ${totalColumns},(select count(*) from grouped) as groups from boxxy_attempt where ${where}`.execute(
        call.db,
      );

    const [overall] = summary.rows;
    const total = totalsSchema.parse(overall);

    const result =
      await sql`${grouped} select * from grouped ${after ? sql`where provider>${after[0]} or (provider=${after[0]} and model>${after[1]})` : sql``} order by provider,model limit ${call.input.limit + 1}`.execute(
        call.db,
      );

    const rows = modelUsage
      .array()
      .parse(result.rows)
      .map((item) => ({ item, key: [item.provider, item.model] satisfies [string, string] }));

    return { output: total, total: total.groups, rows };
  },
});

const timelineItem = costSchema.shape.attempts.element.omit({ models: true });
const timelineRow = timelineItem.extend({ sequence: z.number(), attempt: entityIDSchema });
const countSchema = z.object({ total: z.number() });
const timelineKey = z.tuple([z.number(), entityIDSchema]);

const timeline = defineTool({
  name: 'pepys_boxxy_timeline',
  description:
    'Lists ended attempts in completion order with the step, outcome and price. Use it to trace retries or explain a cost. Each page shows up to 20 attempts. For a touched entity you see only attempts that reported touching it.',
  guidance: { pepys_boxxy_cost: 'Use pepys_boxxy_cost for model totals.' },
  reads,
  narrow: 'One attempt exceeds the result limit. Ask the deployment owner for its source record.',
  input: entityInput,
  output: z.object({}),
  page: { item: timelineItem, key: timelineKey },
  handler: async (call) => {
    const where = selectEntity(call.input.entity);
    const after = call.after;

    const count = await sql`select count(*) as total from boxxy_attempt where ${where}`.execute(
      call.db,
    );

    const selected =
      await sql`select id as attempt,item_id as item,item_type as "itemType",step,run_key as "key",number,ended,outcome,at,usage,cost_usd as "costUSD",cost_basis as "costBasis",sequence
 from boxxy_attempt where ${where}
 ${after ? sql`and (sequence>${after[0]} or (sequence=${after[0]} and id>${after[1]}))` : sql``}
 order by sequence,id limit ${call.input.limit + 1}`.execute(call.db);

    const attempts = timelineRow.array().parse(selected.rows);

    return {
      output: {},
      total: countSchema.parse(count.rows[0]).total,
      rows: attempts.map((item) => ({
        item,
        key: [item.sequence, item.attempt] satisfies [number, EntityID],
      })),
    };
  },
});

const period = z.object({
  from: z.iso
    .datetime()
    .describe('First completion to include in UTC, such as 2026-07-01T00:00:00Z.'),
  until: z.iso
    .datetime()
    .describe('Exclude completions from this UTC time, such as 2026-08-01T00:00:00Z.'),
  rankBy: z
    .enum(['knownCost', 'attempts'])
    .default('knownCost')
    .describe('Rank by recorded spend including estimates by default, or by attempt count.'),
});

const rankedItem = totals.extend({ item: entityIDSchema });

const compare = defineTool({
  name: 'pepys_boxxy_compare',
  description:
    'Ranks work items by recorded spend or attempts completed in a UTC period. Use it to find unusually costly work or repeated attempts. It counts only attempts ending in that period and returns up to 20 items per page. Unknown prices make recorded spend a lower bound.',
  guidance: { pepys_boxxy_timeline: 'Use pepys_boxxy_timeline to examine one item.' },
  reads,
  input: period,
  narrow,
  output: z.object({}),
  page: { item: rankedItem, key: z.tuple([z.number(), entityIDSchema]) },
  handler: async (call) => {
    const input = call.input;
    const from = toTime(input.from);
    const until = toTime(input.until);

    if (from >= until) {
      throw new ToolInputError('Choose an end after the start.');
    }

    const time = sql`case when instr(at,'.')=0 then rtrim(at,'Z') else rtrim(rtrim(rtrim(at,'Z'),'0'),'.') end`;
    const where = sql`at>=${from.slice(0, 19)} and at<${`${until.slice(0, 19)}~`} and ${time}>=${from} and ${time}<${until}`;
    const after = call.after;

    const count =
      await sql`select count(distinct item_id) as total from boxxy_attempt where ${where}`.execute(
        call.db,
      );

    const rank =
      input.rankBy === 'attempts'
        ? sql`count(*)`
        : sql`cast(printf('%.15g',coalesce(sum(cost_usd),0)) as real)`;

    const result = await sql`with ranked as (
 select item_id as item,${totalColumns},${rank} as score from boxxy_attempt where ${where} group by item_id)
 select * from ranked ${after ? sql`where score<${after[0]} or (score=${after[0]} and item>${after[1]})` : sql``}
 order by score desc,item limit ${input.limit + 1}`.execute(call.db);

    const matches = rankedItem.extend({ score: z.number() }).array().parse(result.rows);

    return {
      output: {},
      total: countSchema.parse(count.rows[0]).total,
      rows: matches.map((item) => ({
        item,
        key: [item.score, item.item] satisfies [number, EntityID],
      })),
    };
  },
});

export const boxxyTools = [cost, timeline, compare] as const;

function selectEntity(entity: EntityID) {
  return entity.startsWith('boxxy:item:')
    ? sql`item_id=${entity}`
    : sql`id in (select attempt_id from boxxy_attempt_touched where entity_id=${entity})`;
}

function toTime(value: string) {
  return value
    .replace(/Z$/u, '')
    .replace(/(?<fraction>\.\d*?)0+$/u, '$<fraction>')
    .replace(/\.$/u, '');
}
