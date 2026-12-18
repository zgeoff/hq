// noslop's check lists each finding still open on the pull request, with the reason it refused the
// answer. `--read-only` leaves GitHub's check run as the review set it.
export function buildNoslopCheckCommand(repo: string, number: number): readonly string[] {
  return ['noslop', 'check', '--pr', String(number), '--repo', repo, '--read-only', '--json'];
}
