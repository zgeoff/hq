import { defineRecipe } from '@boxxy/kit';
import { atcSession } from '@zgeoff/boxxy-atc';
import { design } from '../steps/design.ts';
import { buildAgent, daemon, opus, target, writeTools } from './constants.ts';

export const investigationV3 = defineRecipe(design, {
  name: 'investigation-v3',
  worker: atcSession,
  settings: {
    agent: buildAgent,
    daemon,
    target,
    model: opus,
    effort: 'medium',
    prompt: 'prompts/investigation-v2.md',
    tools: [...writeTools],
    skills: [
      'ecosystem',
      'work-items',
      'how',
      'why',
      'design-docs',
      'docs-writing',
      'engineering-principles',
      'cold-read',
      'skill-writing',
      'deslop',
      'ci-design',
      'code-style',
      'testing',
      'npm-publish',
      'architecture',
      'repo-standard',
    ],
  },
  attempts: 2,
  again: ['abandoned'],
  timeoutMinutes: 60,
});
