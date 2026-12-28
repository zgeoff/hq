import { expect, test } from 'bun:test';
import { buildCodexAuth } from './build-codex-auth.ts';

test('it builds a ChatGPT sign-in of placeholders with the real account ID', () => {
  const auth: unknown = JSON.parse(buildCodexAuth('account-kettle'));

  // {"alg":"none","typ":"JWT"}, then the account claim alone, then "placeholder"
  const header = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0';

  const payload = Buffer.from(
    '{"https://api.openai.com/auth":{"chatgpt_account_id":"account-kettle"}}',
  ).toString('base64url');

  expect(auth).toStrictEqual({
    auth_mode: 'chatgpt',
    OPENAI_API_KEY: null,
    tokens: {
      id_token: `${header}.${payload}.cGxhY2Vob2xkZXI`,
      access_token: 'placeholder',
      refresh_token: 'placeholder',
      account_id: 'account-kettle',
    },
    last_refresh: '2099-01-01T00:00:00Z',
  });
});
