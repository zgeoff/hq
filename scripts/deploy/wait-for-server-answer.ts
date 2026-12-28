interface ProbeBounds {
  readonly tries: number;

  // the limit on each try
  readonly timeoutMs: number;

  // the pause after a try that got no answer
  readonly pauseMs: number;
}

// Any HTTP status counts as an answer, so a failure is always the error of a try that got none.
export type ProbeOutcome =
  | { readonly answered: true }
  | {
      readonly answered: false;

      // the error code of the last try, such as ECONNREFUSED, or the error's name, such as
      // TimeoutError, when it has no code
      readonly lastFailure: string;

      // from the first try to the end of the last, pauses included
      readonly waitedMs: number;
    };

// A runner that has just joined the tailnet reaches the server only once the tailnet has spread its
// key, so the first tries can fail. Any HTTP status shows the route is open, a redirect too, so the
// probe never follows one.
export async function waitForServerAnswer(url: string, bounds: ProbeBounds): Promise<ProbeOutcome> {
  const startedAt = performance.now();
  let lastFailure = 'no try ran';

  for (let attempt = 1; attempt <= bounds.tries; attempt += 1) {
    const answer = await readAnswer(url, bounds.timeoutMs);

    if (answer instanceof Response) {
      await answer.body?.cancel();

      return { answered: true };
    }

    lastFailure = answer;

    if (attempt < bounds.tries) {
      await Bun.sleep(bounds.pauseMs);
    }
  }

  return { answered: false, lastFailure, waitedMs: performance.now() - startedAt };
}

// answers the response, or the failure's code when the try got none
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
