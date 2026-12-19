// GitHub treats an owner and a name the same in any case, so the check does too.
export function pickRepoRefusal(repo: string, repos: readonly string[]): string | null {
  const wanted = repo.toLowerCase();

  if (repos.some((allowed) => allowed.toLowerCase() === wanted)) {
    return null;
  }

  return `the repo ${repo} is not one of the deployment's repos; add it to the deployment's repo list to build there`;
}
