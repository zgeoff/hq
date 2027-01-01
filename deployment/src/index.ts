import { githubPlugin } from '@boxxy/github';
import { defineDeployment } from '@boxxy/kit';
import { reporterJsonlPlugin } from '@boxxy/reporter-jsonl';
import { alertFeedPlugin } from '@zgeoff/boxxy-alert-feed';
import { atcPlugin } from '@zgeoff/boxxy-atc';
import { noslopPlugin } from '@zgeoff/boxxy-noslop';
import { pathsPlugin } from '@zgeoff/boxxy-paths';
import { pepysFeedPlugin } from '@zgeoff/boxxy-pepys-feed';
import { alertReview } from './item-types/alert-review.ts';
import { bug } from './item-types/bug.ts';
import { chore } from './item-types/chore.ts';
import { design as designType } from './item-types/design.ts';
import { designedFeature } from './item-types/designed-feature.ts';
import { feature } from './item-types/feature.ts';
import { hillclimb } from './item-types/hillclimb.ts';
import { idea } from './item-types/idea.ts';
import { improvement } from './item-types/improvement.ts';
import { investigation } from './item-types/investigation.ts';
import { perf } from './item-types/perf.ts';
import { refactor } from './item-types/refactor.ts';
import { rollout } from './item-types/rollout.ts';
import { limits } from './policy/limits.ts';
import { pools } from './policy/pools.ts';
import { alertFiringSource } from './sources/alert-firing-source.ts';
import { alertReviewSource } from './sources/alert-review-source.ts';
import { redMain } from './sources/red-main.ts';
import { build } from './steps/build.ts';
import { design } from './steps/design.ts';
import { triage } from './steps/triage.ts';

export default defineDeployment({
  name: 'hq',
  plugins: [
    githubPlugin,
    noslopPlugin,
    pathsPlugin,
    pepysFeedPlugin,
    alertFeedPlugin,
    atcPlugin,
    reporterJsonlPlugin,
  ],
  sources: [redMain, alertFiringSource, alertReviewSource],
  steps: [triage, design, build],
  itemTypes: [
    idea,
    bug,
    feature,
    designedFeature,
    improvement,
    chore,
    refactor,
    perf,
    hillclimb,
    designType,
    investigation,
    rollout,
    alertReview,
  ],
  limits,
  pools,
  settings: {
    'boxxy-atc': {
      skills: { source: 'zgeoff/skills', ref: 'e2d1684668a3c987f14a9b3719d0c1ae89206160' },
    },
  },
});
