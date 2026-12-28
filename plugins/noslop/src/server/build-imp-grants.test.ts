import { expect, test } from 'bun:test';
import { buildImpGrants } from './build-imp-grants.ts';

test('it names each repo once in the GitHub grant', () => {
  const built = buildImpGrants({
    repo: 'acme/kettle',
    configRepos: ['acme/rules', 'acme/kettle'],
    models: {
      codex: { secret: 'codex-chatgpt', paths: [] },
      claude: { secret: 'claude-setup-token', paths: [] },
    },
  });

  expect(built).toMatchObject({
    grants: [{ repos: { owner: 'acme', names: ['kettle', 'rules'] } }, {}, {}],
  });
});

test('it refuses a config repo of another owner', () => {
  const built = buildImpGrants({
    repo: 'acme/kettle',
    configRepos: ['globex/rules'],
    models: {
      codex: { secret: 'codex-chatgpt', paths: [] },
      claude: { secret: 'claude-setup-token', paths: [] },
    },
  });

  expect(built).toStrictEqual({
    kind: 'refused',
    reason:
      'the config repo globex/rules has another owner than acme/kettle, and one grant covers one owner',
  });
});
