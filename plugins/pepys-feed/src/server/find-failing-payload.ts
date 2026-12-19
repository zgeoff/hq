import type { WorkflowFailingPayload, WorkflowStatusRow } from './workflow-table.ts';

// The payload to send for a row, or null when the row is gone, passing, or of a repo outside the
// list. Each repo in the list is an exact `owner/name`.
export function findFailingPayload(
  row: WorkflowStatusRow | undefined,
  repos: readonly string[],
): WorkflowFailingPayload | null {
  if (
    row === undefined ||
    row.state !== 'failing' ||
    row.failing_since === null ||
    !repos.includes(row.repository)
  ) {
    return null;
  }

  return {
    repository: row.repository,
    workflowPath: row.workflow_path,
    event: row.event,
    runID: row.run_id,
    runAttempt: row.run_attempt,
    runURL: row.run_url,
    headSHA: row.head_sha,
    lastPassingSHA: row.last_passing_sha,
    failingSince: row.failing_since,
  };
}
