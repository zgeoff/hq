import { merge } from '@boxxy/github';
import { defineFlow } from '@boxxy/kit';
import type { AnyWorker, Recipe } from '@boxxy/kit';
import { review } from '@zgeoff/boxxy-noslop';
import { changedPathsStep } from '@zgeoff/boxxy-paths';
import { changedPathsV1 } from '../recipes/changed-paths-v1.ts';
import { designV3 } from '../recipes/design-v3.ts';
import { mergeSquashV1 } from '../recipes/merge-squash-v1.ts';
import { reviewNoslopV2 } from '../recipes/review-noslop-v2.ts';
import { build } from '../steps/build.ts';
import { design } from '../steps/design.ts';
import { buildInput } from './build-input.ts';
import { buildReceives, buildReports, toJsonl } from './constants.ts';
import { runBuildToEnd } from './run-build-to-end.ts';
import { runBuild } from './run-build.ts';
import type { BuildRun } from './types.ts';

// One build flow per item type, named `build-<type>`, which differ only in the build recipe. A
// `feature` runs the design step first, unless its design is attended.
export function makeBuildFlow(type: string, buildRecipe: Recipe<typeof build, AnyWorker>) {
  return defineFlow({
    name: `build-${type}`,
    input: buildInput,
    steps: { design, build, review, changedPaths: changedPathsStep, merge },
    recipes: {
      design: designV3,
      build: buildRecipe,
      review: reviewNoslopV2,
      changedPaths: changedPathsV1,
      merge: mergeSquashV1,
    },
    reports: buildReports,
    receives: buildReceives,
    reporters: {
      designWanted: toJsonl,
      goAheadNeeded: toJsonl,
      rulingNeeded: toJsonl,
      buildBlocked: toJsonl,
      landed: toJsonl,
    },
    facts: { 'item.held': [toJsonl] },
    run(item, steps, tools) {
      const target: BuildRun = {
        type,
        item,
        steps,
        tools,
        progress: { pullRequest: null, findings: [] },
      };

      return item.fields.endsUnresolved ? runBuildToEnd(target) : runBuild(target);
    },
  });
}
