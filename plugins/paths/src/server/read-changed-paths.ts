import type { FunctionResult } from '@boxxy/kit/server';
import { z } from 'zod';
import type { changedPathsStep } from '../changed-paths-step.ts';
import { buildChangedPathsResult } from './build-changed-paths-result.ts';

interface ReadOptions {
  // a read-only token for the pull request's repo
  readonly token: string;
  readonly signal: AbortSignal;
  readonly fetch: typeof fetch;
}

type Input = z.output<typeof changedPathsStep.input>;

// the fields of GitHub's answers that the function reads
export const pullRequestSchema = z.object({
  id: z.number(),
  base: z.object({ sha: z.string() }),
  head: z.object({ sha: z.string() }),
  changed_files: z.number(),
});

export const changedFileSchema = z.object({
  filename: z.string(),
  previous_filename: z.string().optional(),
});

const comparisonSchema = z.object({ files: z.array(changedFileSchema).default([]) });

export async function readChangedPaths(
  input: Input,
  options: ReadOptions,
): Promise<FunctionResult<typeof changedPathsStep>> {
  const repo = input.pullRequest.repo;

  const pullRequest = await readGithubJSON(
    `/repos/${repo}/pulls/${input.pullRequest.number}`,
    pullRequestSchema,
    options,
  );

  if (pullRequest.head.sha !== input.head) {
    return buildChangedPathsResult(input.head, pullRequest, []);
  }

  // The comparison names the requested head, so a push after the read above can't change the list.
  const comparison = await readGithubJSON(
    `/repos/${repo}/compare/${pullRequest.base.sha}...${input.head}`,
    comparisonSchema,
    options,
  );

  return buildChangedPathsResult(input.head, pullRequest, comparison.files);
}

async function readGithubJSON<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  options: ReadOptions,
): Promise<z.output<Schema>> {
  const response = await options.fetch(`https://api.github.com${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${options.token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'boxxy-paths',
    },
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to GET ${path}`);
  }

  const body: unknown = await response.json();

  return schema.parse(body);
}
