import type { HistoryBuilder } from '@boxxy/testing';
import type { buildChoreFlow } from '../flows/build-chore-flow.ts';

// The history, plus rounds of the chore flow that review sends back: each round's build pushes a
// head of its own on pull request 31 of `example/notes`, review asks for one change and
// changed-paths lists one source file.
export function buildSentBackRounds(
  history: HistoryBuilder<typeof buildChoreFlow>,
  rounds: readonly number[],
): HistoryBuilder<typeof buildChoreFlow> {
  return rounds.reduce((built, round) => {
    const head = String(round).padStart(40, 'a');

    return built
      .done('build', `build/${round}`, 'built', {
        pullRequest: { repo: 'example/notes', number: 31 },
        head,
        evidence: [],
        openItems: [],
        unusual: null,
        friction: [],
      })
      .done('review', `review/${round}`, 'changes-requested', {
        head,
        findings: [`Escape the titles, round ${round}.`],
      })
      .done('changedPaths', `changed-paths/example/notes/31/${head}`, 'listed', {
        head,
        paths: ['src/export.ts'],
        truncated: false,
      });
  }, history);
}
