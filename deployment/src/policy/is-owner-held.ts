// The owner holds each README because it is a package's public front door.
const readmeName = 'README.md';

const agentInstructionNames = new Set(['AGENTS.md', 'CLAUDE.md']);

// zgeoff/cloud deploys each merge with no stop, so the owner approves these before it. The tailnet
// policy's own test holds the whole rendered policy, so a change that reaches the policy from a file
// outside its folder still has to change that folder.
const cloudHeldPaths = new Set([
  'packages/topology/exposure.json',
  'nixos/hosts/geoffcloud-ovh/disko.nix',
  'nixos/hosts/geoffcloud-home/disko.nix',
  'nixos/hosts/geoffcloud-ovh/cluster-storage.nix',
  'nixos/modules/cluster-storage.nix',
  'nixos/modules/grow-cluster-storage.sh',
  'nixos/modules/tank-cloud.nix',
  'nixos/modules/imp-dataset-key.nix',
  'infra/shared/create-namespace.ts',
  'infra/cluster/create-cluster-provider.ts',
]);

// zgeoff/vers deploys each merge too, and this file protects the live game's database from deletion
const versDatabasePath = 'infra/neon.ts';

// the tailnet policy, and the SSH keys that sign in to the hosts as root
const cloudHeldFolders = ['infra/tailnet/', 'nixos/keys/'];

// A feature's build updates the verify skill's maps, so its top-level SKILL.md and its references
// aren't owner-held. Only the outermost skill counts; the go-ahead section of
// docs/architecture/flows.md lists the edge cases.
const verifySkill = 'verify';

export function isOwnerHeld(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';

  if (name === readmeName || agentInstructionNames.has(name)) {
    return true;
  }

  if (
    path === versDatabasePath ||
    cloudHeldPaths.has(path) ||
    cloudHeldFolders.some((folder) => path.startsWith(folder))
  ) {
    return true;
  }

  if (name === 'SKILL.md') {
    const skillsAt = segments.length - 3;

    const isTopLevelVerifySkill =
      skillsAt >= 0 &&
      segments.indexOf('skills') === skillsAt &&
      segments[skillsAt + 1] === verifySkill;

    return !isTopLevelVerifySkill;
  }

  const referencesAt = segments.findIndex(
    (segment, index) => segment === 'references' && segments[index - 2] === 'skills',
  );

  return referencesAt !== -1 && segments[referencesAt - 1] !== verifySkill;
}
