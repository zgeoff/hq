export interface WorkflowStatusMessageOptions {
  readonly repository?: string;
  readonly workflowPath?: string;
  readonly event?: string;
  readonly state?: string;
  readonly runID?: number;
  readonly runAttempt?: number;
  readonly lastPassingSHA?: string | null;
  readonly failingSince?: string | null;
  readonly operation?: 'insert' | 'update' | 'delete';

  // columns to add or replace in the row, such as a malformed value
  readonly columns?: Readonly<Record<string, unknown>>;
}

// One State Protocol message of pepys's `github_workflow_status` table. It fails by default, with a
// run of the invented repo `wren/kite`.
export function buildWorkflowStatusMessage(options: WorkflowStatusMessageOptions = {}) {
  const repository = options.repository ?? 'wren/kite';
  const workflowPath = options.workflowPath ?? '.github/workflows/main.yml';
  const event = options.event ?? 'push';
  const state = options.state ?? 'failing';
  const runID = options.runID ?? 50_103_693_619;
  const defaultFailingSince = state === 'failing' ? '2026-10-04T09:09:00Z' : null;

  return {
    type: 'github_workflow_status',
    key: JSON.stringify([`github:workflow_status:902:${event}:${workflowPath}`]),
    value: {
      id: `github:workflow_status:902:${event}:${workflowPath}`,
      repository_id: '902',
      repository,
      workflow_path: workflowPath,
      event,
      state,
      run_id: runID,
      run_number: 26,
      run_attempt: options.runAttempt ?? 1,
      run_url: `https://github.com/${repository}/actions/runs/${runID}`,
      head_sha: 'a4c8d8436a4c8d8436a4c8d8436a4c8d8436a4c8',
      run_started_at: '2026-10-04T09:05:00Z',
      completed_at: '2026-10-04T09:09:00Z',
      last_passing_sha:
        options.lastPassingSHA === undefined
          ? 'f8d09579bf8d09579bf8d09579bf8d09579bf8d0'
          : options.lastPassingSHA,
      failing_since:
        options.failingSince === undefined ? defaultFailingSince : options.failingSince,
      ...options.columns,
    },
    headers: { operation: options.operation ?? 'insert' },
  };
}
