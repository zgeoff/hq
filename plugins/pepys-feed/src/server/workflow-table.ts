import { z } from 'zod';
import type { workflowFailing } from '../workflow-failing.ts';

export const workflowStatusTable = 'github_workflow_status';

// Only the columns the payload needs. A failing row with no start of failure can't fill the payload,
// so it counts as malformed.
const workflowStatusRow = z
  .object({
    repository: z.string(),
    workflow_path: z.string(),
    event: z.enum(['push', 'schedule']),
    state: z.enum(['passing', 'failing']),
    run_id: z.number(),
    run_attempt: z.number(),
    run_url: z.string(),
    head_sha: z.string(),
    last_passing_sha: z.string().nullable(),
    failing_since: z.string().nullable(),
  })
  .refine((row) => row.state === 'passing' || row.failing_since !== null);

export type WorkflowStatusRow = z.output<typeof workflowStatusRow>;

export type WorkflowFailingPayload = z.output<typeof workflowFailing.payload>;

const messageEnvelope = z.object({ type: z.string() });

const stateMessage = z.object({
  key: z.string(),
  value: z.unknown().optional(),
  headers: z.object({ operation: z.enum(['insert', 'update', 'delete']) }),
});

// `ignored`: a message of another table, such as `link`. `rejected`: a message of this table that
// doesn't parse; `key` is null when the message has no key to name.
export type AppliedMessage =
  | { readonly kind: 'ignored' }
  | { readonly kind: 'rejected'; readonly key: string | null }
  | { readonly kind: 'changed'; readonly key: string };

export interface WorkflowTable {
  readonly apply: (message: unknown) => AppliedMessage;
  readonly findRow: (key: string) => WorkflowStatusRow | undefined;
  readonly collect: () => readonly string[];
}

// The copy of the table that the feed's messages build, with no I/O. It keeps nothing for a message
// of another table.
export function createWorkflowTable(): WorkflowTable {
  const rows = new Map<string, WorkflowStatusRow>();

  return {
    apply: (message) => {
      const envelope = messageEnvelope.safeParse(message);

      if (!envelope.success) {
        return { kind: 'rejected', key: null };
      }

      if (envelope.data.type !== workflowStatusTable) {
        return { kind: 'ignored' };
      }

      const parsed = stateMessage.safeParse(message);

      if (!parsed.success) {
        return { kind: 'rejected', key: null };
      }

      const key = parsed.data.key;

      if (parsed.data.headers.operation === 'delete') {
        rows.delete(key);

        return { kind: 'changed', key };
      }

      const row = workflowStatusRow.safeParse(parsed.data.value);

      if (!row.success) {
        rows.delete(key);

        return { kind: 'rejected', key };
      }

      rows.set(key, row.data);

      return { kind: 'changed', key };
    },
    findRow: (key) => rows.get(key),
    collect: () => [...rows.keys()],
  };
}
