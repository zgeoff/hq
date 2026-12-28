interface NoAnswer {
  readonly tries: number;
  readonly lastFailure: string;
  readonly waitedMs: number;
}

// The CI log is public, so the message names only the host, never the URL's credential, path or
// query. A URL with no host, such as one missing its scheme, is named by its variable instead.
export function formatNoAnswerMessage(serverURL: string, noAnswer: NoAnswer): string {
  const host = URL.parse(serverURL)?.host ?? '';
  const named = host === '' ? 'BOXXY_URL, which is not a URL with a host,' : host;
  const seconds = Math.round(noAnswer.waitedMs / 1000);

  return `the boxxy server at ${named} did not answer after ${noAnswer.tries} tries over ${seconds} seconds, and the last try failed with ${noAnswer.lastFailure}\n`;
}
