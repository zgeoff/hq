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
  ['infra/tailnet/tailnet-policy.ts'],
  ['infra/tailnet/tailnet-policy.test.ts'],
  ['nixos/keys/owner.pub'],
  ['packages/topology/exposure.json'],
  ['nixos/hosts/geoffcloud-ovh/disko.nix'],
  ['nixos/hosts/geoffcloud-home/disko.nix'],
  ['nixos/hosts/geoffcloud-ovh/cluster-storage.nix'],
  ['nixos/modules/cluster-storage.nix'],
  ['nixos/modules/grow-cluster-storage.sh'],
  ['nixos/modules/tank-cloud.nix'],
  ['nixos/modules/imp-dataset-key.nix'],
  ['infra/shared/create-namespace.ts'],
  ['infra/cluster/create-cluster-provider.ts'],
  ['infra/neon.ts'],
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
  ['infra/cluster/create-nixie.ts'],
  ['packages/topology/constants.json'],
  ['nixos/hosts/geoffcloud-ovh/hardware.nix'],
  ['nixos/hosts/geoffcloud-home/create-pools.sh'],
])('it reads %s as no owner-held path', (path) => {
  expect(isOwnerHeld(path)).toBeFalse();
});
