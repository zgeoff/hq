import type { ListedImp } from './types.ts';

// the imps of the reviews' project that no live attempt names
export function collectStrayImps(
  imps: readonly ListedImp[],
  project: string,
  live: ReadonlySet<string>,
): string[] {
  return imps
    .filter((imp) => imp.project === project && !live.has(imp.name))
    .map((imp) => imp.name);
}
