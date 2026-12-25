import { defineRecipe } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { design } from '../steps/design.ts';
import { buildAgent, daemon, opus, target, writeTools } from './constants.ts';

export const planV3 = defineRecipe(design, {
  name: 'plan-v3',
  worker: atcSession,
  settings: {
    agent: buildAgent,
    daemon,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/plan-v3.md',
    tools: [...writeTools],
    skills: [
      'ecosystem',
      'engineering-principles',
      'architecture',
      'work-items',
      'how',
      'why',
      'bake-off',
      'second-opinion',
      'show-me',
      'code-style',
      'testing',
      'ci-design',
      'skill-writing',
      'docs-writing',
      'cold-read',
      'deslop',
      'design-docs',
      'npm-publish',
      'repo-standard',
      'blast-radius',
    ],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: 60,
});
