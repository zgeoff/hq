// One finding of a noslop review result, as its `findings` list holds it.
export function buildMockNoslopFinding(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    id: 'aaaaaaaaaaaaaaaa',
    lens: 'correctness',
    callID: 'call-1',
    title: 'The boil time ignores the altitude',
    body: 'The boil time is the same at every altitude.',
    anchor: { path: 'src/boil.ts', startLine: 14, endLine: 16 },
    severity: 'P1',
    criterion: 'wrong-result-main-path',
    verdict: 'CONFIRMED',
    writtenByChange: true,
    ...overrides,
  };
}
