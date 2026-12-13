import { defineConsumer, defineTable } from '@pepys/kit';
import { boxxyFamilies } from './boxxy-families.ts';

// One row per attempt that ended, settled or returned, with what it spent, and one row per outside
// entity a settled attempt touched. The cost query joins an item or a touched entity to its
// attempts through these two tables.
export const boxxyAttemptConsumer = defineConsumer({
  name: 'boxxy_attempt',
  entry: new URL('consumers/boxxy-attempt.consumer.ts', import.meta.url),
  input: { mode: 'fact', streams: [boxxyFamilies.attempt.stream] },
  tables: {
    boxxy_attempt: defineTable({
      columns: {
        // `boxxy:attempt:<attempt ID>`
        id: { kind: 'entityID' },

        // the sequence of the fact that ended it, the only order boxxy's facts keep
        sequence: { kind: 'integer' },
        item_id: { kind: 'entityID' },
        item_type: { kind: 'text' },
        step: { kind: 'text' },
        run_key: { kind: 'text' },
        number: { kind: 'integer' },

        // how it settled, `done`, `failed`, `timed-out` or `cancelled`, or `returned`
        ended: { kind: 'text' },

        // the outcome of a `done` attempt
        outcome: { kind: 'text', nullable: true },

        // `reported`, or `unavailable` when the worker could not read what the attempt spent
        usage: { kind: 'text' },

        // one entry per model the attempt called, as boxxy's usage gives them
        models: { kind: 'json' },
        cost_usd: { kind: 'real', nullable: true },

        // `charged` or `list-price`, null with no cost
        cost_basis: { kind: 'text', nullable: true },
        at: { kind: 'timestamp' },
      },
      primaryKey: ['id'],
      indexes: [{ columns: ['item_id', 'sequence', 'id'] }, { columns: ['at'] }],
    }),
    boxxy_attempt_touched: defineTable({
      columns: {
        attempt_id: { kind: 'entityID' },

        // as the worker reported it, such as `github:pull_request:<GitHub's own ID>`
        entity_id: { kind: 'entityID' },
      },
      primaryKey: ['attempt_id', 'entity_id'],
      indexes: [{ columns: ['entity_id'] }],
    }),
  },
  entityViews: [
    {
      table: 'boxxy_attempt',
      kind: 'boxxy:attempt',
      id: 'id',
      title: 'step',
      url: null,
      actor: null,
      updatedAt: 'at',
    },
  ],
  reads: [],
  links: [],
});
