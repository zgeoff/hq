import { z } from 'zod';

export const workflowFailing = {
  kind: 'event',
  name: 'workflow-failing',

  // one failing row of pepys's `github_workflow_status` table
  payload: z.object({
    repository: z.string(),
    workflowPath: z.string(),
    event: z.enum(['push', 'schedule']),
    runID: z.number(),
    runAttempt: z.number(),
    runURL: z.string(),
    headSHA: z.string(),
    lastPassingSHA: z.string().nullable(),
    failingSince: z.string(),
  }),
} as const;
