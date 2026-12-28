import type { ImpGrant } from './types.ts';

export interface NoslopModel {
  // the impd secret that signs the model's requests
  readonly secret: string;

  // the request paths the broker serves under the grant
  readonly paths: readonly string[];
}

export interface ImpGrantScope {
  readonly repo: string;
  readonly configRepos: readonly string[];
  readonly models: { readonly codex: NoslopModel; readonly claude: NoslopModel };
}

export type ImpGrants =
  | { readonly kind: 'grants'; readonly grants: readonly ImpGrant[] }
  | { readonly kind: 'refused'; readonly reason: string };

// the GitHub App secret that reads, and writes nothing
const readSecret = 'gh-read';

// A GitHub App grant answers 404 for any repo its list leaves out, even a public one, so it names
// the reviewed repo and every config repo. One grant covers one owner's repos.
export function buildImpGrants(scope: ImpGrantScope): ImpGrants {
  const [owner = '', name = ''] = scope.repo.split('/');
  const repos = scope.configRepos.map((repo) => repo.split('/'));
  const other = scope.configRepos.find((repo) => repo.split('/')[0] !== owner);

  if (other !== undefined) {
    return {
      kind: 'refused',
      reason: `the config repo ${other} has another owner than ${scope.repo}, and one grant covers one owner`,
    };
  }

  const names = [...new Set([name, ...repos.map((repo) => repo[1] ?? '')])];
  const codex = scope.models.codex;
  const claude = scope.models.claude;

  return {
    kind: 'grants',
    grants: [
      { secret: readSecret, repos: { owner, names } },
      { secret: codex.secret, paths: codex.paths },
      { secret: claude.secret, paths: claude.paths },
    ],
  };
}
