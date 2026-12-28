import type { Clock } from '@zgeoff/std';

interface ProbeBounds {
  readonly tries: number;

  // the limit on each try
  readonly timeoutMs: number;

  // the pause after a try that got no answer
  readonly pauseMs: number;
}

export type ProbeOutcome =
  | { readonly kind: 'answered' }
  | { readonly kind: 'no-answer'; readonly lastFailure: string; readonly waitedMs: number };

// A runner that has just joined the tailnet reaches the server only once the tailnet has spread its
// key, so the first tries can fail. Any HTTP status shows the route is open, a redirect too, so the
// probe never follows one.
export async function waitForServerAnswer(
  url: string,
  bounds: ProbeBounds,
  clock: Clock,
): Promise<ProbeOutcome> {
  const startedAtMs = clock.now();
  let lastFailure = 'no try ran';

  for (let attempt = 1; attempt <= bounds.tries; attempt += 1) {
    const answer = await readAnswer(url, bounds.timeoutMs);

    if (answer instanceof Response) {
      await answer.body?.cancel();

      return { kind: 'answered' };
    }

    lastFailure = answer;

    if (attempt < bounds.tries) {
      await clock.sleep(bounds.pauseMs);
    }
  }

  return { kind: 'no-answer', lastFailure, waitedMs: clock.now() - startedAtMs };
}

async function readAnswer(url: string, timeoutMs: number): Promise<Response | string> {
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    return await fetch(url, { redirect: 'manual', signal });
  } catch (error) {
    return describeFailure(error);
  }
}

// A DOMException, such as a timeout, has a number as its code, so its name says more.
function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const code: unknown = Reflect.get(error, 'code');

  return typeof code === 'string' && code !== '' ? code : error.name;
}
