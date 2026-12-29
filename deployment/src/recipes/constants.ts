// The atc agent entries the agent recipes run as. Triage's entry holds a GitHub role that reads every
// repo; the entry of every recipe that writes holds a role that builds on the run's repo. A bug
// build's entry also reads Grafana.
export const readAgent = 'boxxy-read';
export const buildAgent = 'boxxy-build';
export const bugBuildAgent = 'boxxy-build-bug';

// the atc daemon on the home server, and its imp target, which gives each session an imp of its own
export const daemon = 'geoffcloud-home';
export const target = 'geoffcloud-home';
export const opus = 'claude-opus-5-5';
export const readTools = ['Read', 'Glob', 'Grep', 'Bash', 'Skill', 'Agent'] as const;
export const writeTools = [...readTools, 'Edit', 'Write', 'WebFetch', 'WebSearch'] as const;
export const buildTimeoutMinutes = 60;

export const buildSkills = [
  'engineering-principles',
  'architecture',
  'how',
  'why',
  'blast-radius',
  'pr-evidence',
  'code-style',
  'testing',
  'docs-writing',
  'second-opinion',
  'show-me',
  'ci-design',
  'cold-read',
  'design-docs',
  'skill-writing',
  'deslop',
  'work-items',
  'npm-publish',
  'repo-standard',
  'bake-off',
] as const;
