import type { ModelUsage, Reading, Usage } from '@boxxy/model';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { SessionAnswer } from './types.ts';

// the request's `outcomes` schema requires `result`, one of the step's outcomes
const structuredOutputSchema = z.object({
  result: z.object({ outcome: z.string(), value: z.unknown() }),
});

// Picks the attempt's reading from its own turn, as `session.get` answered it at that turn. One
// turn is one attempt, so atc's usage for the turn is the attempt's own.
export function pickTurnReading(answer: SessionAnswer): Reading {
  const turn = answer.turn;

  if (turn === null) {
    return { kind: 'gone' };
  }

  if (turn.end === null) {
    return {
      kind: 'going',
      lastActivityAt: answer.lastActivityAt,
      usage: { kind: 'unavailable' },
    };
  }

  return match(turn.end)
    .returnType<Reading>()
    .with({ kind: 'result' }, (end) => {
      const usage = buildUsage(end.usage);
      const parsed = structuredOutputSchema.safeParse(end.output);

      return parsed.success
        ? {
            kind: 'done',
            outcome: parsed.data.result.outcome,
            value: parsed.data.result.value,
            usage,
          }
        : { kind: 'failed', reason: 'the agent ended with no structured output', usage };
    })
    .with({ kind: 'failed', reason: 'usage_limit' }, (end) => ({
      kind: 'not-now',
      reason: `usage limit: ${end.detail}`,
      usage: buildUsage(end.usage),
    }))
    .with({ kind: 'failed', reason: 'host_unavailable' }, (end) => ({
      kind: 'not-now',
      reason: `host unavailable: ${end.detail}`,
      usage: buildUsage(end.usage),
    }))
    .with({ kind: 'failed', reason: 'process_lost' }, () => ({ kind: 'gone' }))
    .with({ kind: 'failed', reason: 'stopped' }, (end) => ({
      kind: 'failed',
      reason: 'the attempt was stopped',
      usage: buildUsage(end.usage),
    }))
    .with(
      { kind: 'failed', reason: 'agent_error' },
      { kind: 'failed', reason: 'no_result' },
      (end) => ({
        kind: 'failed',
        reason: `${end.reason}: ${end.detail}`,
        usage: buildUsage(end.usage),
      }),
    )
    .with({ kind: 'done' }, () => ({
      kind: 'failed',
      reason: 'the turn ended as a terminal turn, with no result',
      usage: { kind: 'unavailable' },
    }))
    .exhaustive();
}

type TurnEnd = NonNullable<NonNullable<SessionAnswer['turn']>['end']>;

type TurnUsage = Extract<TurnEnd, { readonly kind: 'result' }>['usage'];

// atc counts the cache reads and writes apart from the input tokens, and boxxy counts them inside.
// `costUsd` is the harness's list price, never a charge.
function buildUsage(usage: TurnUsage | null): Usage {
  if (usage === null) {
    return { kind: 'unavailable' };
  }

  const models = Object.entries(usage.models).flatMap(([model, used]): ModelUsage[] =>
    used.inputTokens + used.outputTokens + used.cacheReadTokens + used.cacheWriteTokens === 0
      ? []
      : [
          {
            provider: 'anthropic',
            model,
            inputTokens: used.inputTokens + used.cacheReadTokens + used.cacheWriteTokens,
            outputTokens: used.outputTokens,
            cacheReadInputTokens: used.cacheReadTokens,
            cacheWriteInputTokens: used.cacheWriteTokens,
          },
        ],
  );

  return {
    kind: 'reported',
    models,
    cost: usage.costUsd === null ? null : { usd: usage.costUsd, basis: 'list-price' },
  };
}
