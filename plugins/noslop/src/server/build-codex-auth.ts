// Codex's sign-in file for an imp. Every token is a placeholder, which the broker replaces; only the
// account ID is real, because Codex names it on each request.
export function buildCodexAuth(accountID: string): string {
  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: accountID } };

  const idToken = [
    JSON.stringify({ alg: 'none', typ: 'JWT' }),
    JSON.stringify(claims),
    'placeholder',
  ]
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');

  return JSON.stringify({
    auth_mode: 'chatgpt',
    OPENAI_API_KEY: null,
    tokens: {
      id_token: idToken,
      access_token: 'placeholder',
      refresh_token: 'placeholder',
      account_id: accountID,
    },

    // far ahead, so Codex never tries to refresh a placeholder
    last_refresh: '2099-01-01T00:00:00Z',
  });
}
