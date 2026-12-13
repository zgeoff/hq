import { definePresentation } from '@pepys/kit';
import { boxxyAttemptConsumer } from '../boxxy-attempt-consumer.ts';

export const attemptPresentation = definePresentation({
  consumer: boxxyAttemptConsumer,
  kind: 'boxxy:attempt',
  search: ['item_type', 'run_key', 'outcome'],
  summary: (row) => ({
    step: row.step,
    attempt: row.number,
    ended: row.ended,
    outcome: row.outcome,
    usage: row.usage,
    costUSD: row.cost_usd,
    costBasis: row.cost_basis,
  }),
  fields: {
    models: {
      description: 'Usage by provider and model for the attempt.',
      read: (row) => (row.usage === 'reported' ? JSON.stringify(row.models) : null),
    },
  },
});
