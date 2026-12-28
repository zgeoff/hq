import { z } from 'zod';

const repoSchema = z.object({ default_branch: z.string() });

// Reads the default branch of a GitHub repo, such as `acme/widgets`. atc's git workspace takes a
// branch by name and resolves no default, so the worker names the branch itself. Answers null for a
// repo that the token can't read, which no wait puts right.
export async function readDefaultBranch(
  repo: string,
  token: string,
  fetchFunction: typeof fetch,
): Promise<string | null> {
  const response = await fetchFunction(`https://api.github.com/repos/${repo}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'boxxy-atc',
    },
  });

  if (response.status === 404 || (response.status === 403 && !isRateLimited(response.headers))) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to GET /repos/${repo}`);
  }

  const body: unknown = await response.json();

  return repoSchema.parse(body).default_branch;
}

// GitHub answers 403 for a rate limit too, and marks it with one of these headers.
function isRateLimited(headers: Headers): boolean {
  return headers.has('retry-after') || headers.get('x-ratelimit-remaining') === '0';
}
