import { defineRecipe } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { build } from '../steps/build.ts';
import { buildAgent, buildSkills, opus, target, writeTools } from './constants.ts';

export const buildPerfV2 = defineRecipe(build, {
  name: 'build-perf-v2',
  worker: atcSession,
  settings: {
    agent: buildAgent,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/build-perf-v2.md',
    tools: [...writeTools],
    skills: [...buildSkills],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: 60,
});
