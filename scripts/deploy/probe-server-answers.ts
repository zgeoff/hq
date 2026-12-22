interface ProbeBounds {
  readonly tries: number;

  // the limit on each try
  readonly timeoutMs: number;

  // the pause after a try that got no answer
  readonly pauseMs: number;
}

// A runner that has just joined the tailnet reaches the server only once the tailnet has spread its
// key, so the first tries can fail. Any HTTP status shows the route is open, a redirect too, so the
// probe never follows one.
export async function probeServerAnswers(url: string, bounds: ProbeBounds): Promise<boolean> {
  for (let attempt = 1; attempt <= bounds.tries; attempt += 1) {
    const response = await readAnswer(url, bounds.timeoutMs);

    if (response !== null) {
      await response.body?.cancel();

      return true;
    }

    if (attempt < bounds.tries) {
      await Bun.sleep(bounds.pauseMs);
    }
  }

  return false;
}

async function readAnswer(url: string, timeoutMs: number): Promise<Response | null> {
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    return await fetch(url, { redirect: 'manual', signal });
  } catch {
    return null;
  }
}
