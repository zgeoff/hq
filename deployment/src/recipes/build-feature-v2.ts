import { defineRecipe } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { build } from '../steps/build.ts';
import {
  buildAgent,
  buildSkills,
  buildTimeoutMinutes,
  daemon,
  opus,
  target,
  writeTools,
} from './constants.ts';

export const buildFeatureV2 = defineRecipe(build, {
  name: 'build-feature-v2',
  worker: atcSession,
  settings: {
    agent: buildAgent,
    daemon,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/build-feature-v2.md',
    tools: [...writeTools],
    skills: [...buildSkills],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: buildTimeoutMinutes,
});
