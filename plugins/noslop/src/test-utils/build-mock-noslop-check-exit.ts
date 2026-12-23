import type { ProcessExit } from '@boxxy/kit/server';

interface OpenFinding {
  readonly id: string;
  readonly title: string;
  readonly reason: string;
  readonly answer: { readonly kind: string; readonly text: string } | null;
}

// The exit of `noslop check --read-only --json`, which is 1 while a finding is open.
export function buildMockNoslopCheckExit(open: readonly OpenFinding[] = []): ProcessExit {
  const title = open.length > 0 ? `${open.length} findings are open.` : 'No open finding (0)';

  return {
    code: open.length > 0 ? 1 : 0,
    stdout: JSON.stringify({
      conclusion: open.length > 0 ? 'failure' : 'success',
      title,
      summary:
        open.length > 0
          ? [title, ...open.map((item) => `- \`${item.id}\` ${item.title}: ${item.reason}`)].join(
              '\n',
            )
          : '',
      open,
    }),
    stderr: '',
  };
}
