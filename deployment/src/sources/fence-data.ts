// The text in a `text` code block whose fence is longer than any run of backticks in it, so no line
// of the text can close the block.
export function fenceData(data: string): string {
  const longestRun = Math.max(0, ...(data.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));

  return `${fence}text\n${data}\n${fence}`;
}
