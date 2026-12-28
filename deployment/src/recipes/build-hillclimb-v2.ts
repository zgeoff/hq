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

export const buildHillclimbV2 = defineRecipe(build, {
  name: 'build-hillclimb-v2',
  worker: atcSession,
  settings: {
    agent: buildAgent,
    daemon,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/build-hillclimb-v2.md',
    tools: [...writeTools],
    skills: [...buildSkills],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: buildTimeoutMinutes,
});
