import { defineRecipe } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { build } from '../steps/build.ts';
import {
  bugBuildAgent,
  buildSkills,
  buildTimeoutMinutes,
  daemon,
  opus,
  target,
  writeTools,
} from './constants.ts';

export const buildBugV2 = defineRecipe(build, {
  name: 'build-bug-v2',
  worker: atcSession,
  settings: {
    agent: bugBuildAgent,
    daemon,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/build-bug-v2.md',
    tools: [...writeTools],
    skills: [...buildSkills],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: buildTimeoutMinutes,
});
