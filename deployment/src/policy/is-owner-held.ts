// The owner holds each README because it is a package's public front door.
const readmeName = 'README.md';

const agentInstructionNames = new Set(['AGENTS.md', 'CLAUDE.md']);

// A feature's build updates the verify skill's maps and its feature index, so the owner holds
// neither the verify skill's top-level SKILL.md nor the files under its references folder. A
// README.md, AGENTS.md, CLAUDE.md or nested SKILL.md there stays owner-held.
const verifySkill = 'verify';

export function isOwnerHeld(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';

  if (name === readmeName || agentInstructionNames.has(name)) {
    return true;
  }

  if (name === 'SKILL.md') {
    return !(segments.at(-2) === verifySkill && segments.at(-3) === 'skills');
  }

  const referencesAt = segments.findIndex(
    (segment, index) => segment === 'references' && segments[index - 2] === 'skills',
  );

  return referencesAt !== -1 && segments[referencesAt - 1] !== verifySkill;
}
