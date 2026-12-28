// The CI log is public, so the message names only the host, never the URL's credential, path or
// query.
export function formatNoAnswerMessage(serverURL: string, lastFailure: string): string {
  const host = URL.canParse(serverURL) ? new URL(serverURL).host : 'BOXXY_URL, which is not a URL,';

  return `the boxxy server at ${host} did not answer after 30 tries, and the last try failed with ${lastFailure}\n`;
}
