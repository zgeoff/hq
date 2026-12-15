// The owner holds each README because it is a package's public front door.
const readmeName = 'README.md';

const agentInstructionNames = new Set(['AGENTS.md', 'CLAUDE.md']);

// A feature's build updates the verify skill's maps, so its top-level SKILL.md and its references
// aren't owner-held. Only the outermost skill's references folder counts; the go-ahead section of
// docs/architecture/flows.md lists the edge cases.
const verifySkill = 'verify';

export function isOwnerHeld(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';

  if (name === readmeName || agentInstructionNames.has(name)) {
    return true;
  }

  const referencesAt = segments.findIndex(
    (segment, index) => segment === 'references' && segments[index - 2] === 'skills',
  );

  if (name === 'SKILL.md') {
    const isTopLevelVerifySkill = segments.at(-2) === verifySkill && segments.at(-3) === 'skills';

    return referencesAt !== -1 || !isTopLevelVerifySkill;
  }

  return referencesAt !== -1 && segments[referencesAt - 1] !== verifySkill;
}
