import { expect, test } from 'bun:test';
import { isOwnerHeld } from './is-owner-held.ts';

test.each([
  ['README.md'],
  ['plugins/paths/README.md'],
  ['.agents/skills/verify/README.md'],
  ['AGENTS.md'],
  ['docs/AGENTS.md'],
  ['CLAUDE.md'],
  ['SKILL.md'],
  ['templates/SKILL.md'],
  ['.agents/skills/project-testing/SKILL.md'],
  ['.agents/skills/project-testing/references/seeding.md'],
  ['skills/verify-docs/SKILL.md'],
  ['skills/verify-docs/references/maps.md'],
  ['skills/pack/references/skills/verify/references/guide.md'],
  ['skills/pack/references/skills/verify/SKILL.md'],
  ['.agents/skills/verify/references/skills/verify/SKILL.md'],
  ['.agents/skills/verify/nested/SKILL.md'],
  ['skills/verify/skills/verify/SKILL.md'],
  ['verify/SKILL.md'],
])('it reads %s as an owner-held path', (path) => {
  expect(isOwnerHeld(path)).toBeTrue();
});

test.each([
  ['src/save-note.ts'],
  ['docs/architecture/overview.md'],
  ['.github/workflows/ci.yml'],
  ['readme.txt'],
  ['readme.md'],
  ['.agents/skills/verify/SKILL.md'],
  ['skills/verify/SKILL.md'],
  ['.agents/skills/verify/references/maps/notes.md'],
  ['.agents/skills/project-testing/notes.md'],
  ['docs/references/glossary.md'],
])('it reads %s as no owner-held path', (path) => {
  expect(isOwnerHeld(path)).toBeFalse();
});
